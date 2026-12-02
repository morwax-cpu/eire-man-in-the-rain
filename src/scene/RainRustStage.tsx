import { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createOxidizingWireMaterials } from './rustMaterial';
import {
  createWireCharacter,
  resetWalkEventTracker,
  updateWireCharacterWalk,
} from './wireCharacter';
import { createRainEnvironment } from './rainEnvironment';
import { RainSoundEngine } from './rainAudio';
import {
  ActiveRecorderSession,
  createVideoRecorderSession,
  ExportFormat,
  VIDEO_ASPECT_PRESETS,
  VideoAspectPresetId,
} from './videoExporter';

export type { ExportFormat, VideoAspectPresetId };
export { VIDEO_ASPECT_PRESETS };
export type CameraMode = 'director' | 'profile' | 'closeup' | 'free';

export const FILM_DURATION_SEC = 90;

export interface StageStateSnapshot {
  filmTime: number;
  rustProgress: number;
  isPlaying: boolean;
  isRecording: boolean;
  isFinalizingExport: boolean;
  recordingFormat: ExportFormat | null;
  recordElapsed: number;
}

export interface RainRustStageHandle {
  seekToTime: (seconds: number) => void;
  setManualRust: (value: number | null) => void;
  restartFilm: () => void;
  startVideoRecording: (format: ExportFormat) => Promise<boolean>;
  stopVideoRecording: () => void;
}

interface RainRustStageProps {
  isPlaying: boolean;
  cameraMode: CameraMode;
  aspectPreset: VideoAspectPresetId;
  rainIntensity: number; // 0.35 (light) -> 1.0 (storm)
  soundEnabled: boolean;
  manualRustOverride: number | null;
  onTickState: (snap: StageStateSnapshot) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onRecordingComplete: (
    blobUrl: string,
    mimeType: string,
    format: ExportFormat,
    aspectPreset: VideoAspectPresetId
  ) => void;
  onRecordingError: (msg: string) => void;
  onWebglError: (msg: string) => void;
}

function computeResponsiveFov(aspect: number): number {
  if (aspect < 0.65) return 56; // 9:16 Reels
  if (aspect < 0.9) return 49; // 4:5 Instagram Feed Post
  if (aspect < 1.15) return 46; // 1:1 Square Post
  return 44; // 16:9 Widescreen
}

// Pre-allocated scratch vectors for smooth damped camera choreography
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();
const _footWorld = new THREE.Vector3();

function computeDirectorShot(
  tNorm: number,
  outPos: THREE.Vector3,
  outTarget: THREE.Vector3
) {
  // Unified single-take perspective strictly from the RIGHT SIDE (+X) for the entire 1.5-minute film,
  // concluding with a slow cinematic zoom-in onto the deeply rusted wire figure.
  const zoomStart = 0.76; // 01:08 -> 01:30 slow closing zoom-in

  if (tNorm < zoomStart) {
    // Steady, consistent right-side 3/4 tracking shot framing full head-to-toe forward walk down Levinsky St.
    const p = tNorm / zoomStart;
    outPos.set(
      THREE.MathUtils.lerp(2.08, 1.96, p),
      THREE.MathUtils.lerp(1.13, 1.11, p),
      THREE.MathUtils.lerp(1.74, 1.58, p)
    );
    outTarget.set(0, 1.06, 0.06);
  } else {
    // Finale (last ~22s): Smooth uninterrupted zoom-in from the exact same right-side axis onto the rusting character
    const rawP = (tNorm - zoomStart) / (1.0 - zoomStart);
    const ease = rawP * rawP * (3.0 - 2.0 * rawP);
    outPos.set(
      THREE.MathUtils.lerp(1.96, 0.78, ease),
      THREE.MathUtils.lerp(1.11, 1.62, ease),
      THREE.MathUtils.lerp(1.58, 0.84, ease)
    );
    outTarget.set(
      0,
      THREE.MathUtils.lerp(1.06, 1.58, ease),
      THREE.MathUtils.lerp(0.06, 0.04, ease)
    );
  }
}

function computePresetShot(
  mode: CameraMode,
  outPos: THREE.Vector3,
  outTarget: THREE.Vector3
) {
  if (mode === 'profile') {
    outPos.set(2.3, 1.1, 0.65);
    outTarget.set(0, 1.06, 0.05);
  } else if (mode === 'closeup') {
    outPos.set(0.84, 1.64, 0.86);
    outTarget.set(0, 1.6, 0.04);
  } else {
    outPos.set(2.08, 1.13, 1.74);
    outTarget.set(0, 1.06, 0.06);
  }
}

export const RainRustStage = forwardRef<RainRustStageHandle, RainRustStageProps>(
  function RainRustStage(
    {
      isPlaying,
      cameraMode,
      aspectPreset,
      rainIntensity,
      soundEnabled,
      manualRustOverride,
      onTickState,
      onCameraModeChange,
      onRecordingComplete,
      onRecordingError,
      onWebglError,
    },
    ref
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);

    // Keep live reactive props in refs so WebGL scene never tears down on UI updates
    const propsRef = useRef({
      isPlaying,
      cameraMode,
      aspectPreset,
      rainIntensity,
      soundEnabled,
      manualRustOverride,
      onTickState,
      onCameraModeChange,
      onRecordingComplete,
      onRecordingError,
      onWebglError,
    });
    propsRef.current = {
      isPlaying,
      cameraMode,
      aspectPreset,
      rainIntensity,
      soundEnabled,
      manualRustOverride,
      onTickState,
      onCameraModeChange,
      onRecordingComplete,
      onRecordingError,
      onWebglError,
    };

    // Mutable simulation & recording state owned by the WebGL loop
    const simRef = useRef({
      filmTime: 0,
      walkPhase: 0,
      distanceWalked: 0,
      elapsed: 0,
      rustProgress: 0,
      isRecording: false,
      isFinalizingExport: false,
      recordingFormat: null as ExportFormat | null,
      recordStartElapsed: 0,
      recordElapsed: 0,
      recorderSession: null as ActiveRecorderSession | null,
      canvas: null as HTMLCanvasElement | null,
      audio: null as RainSoundEngine | null,
      snapCameraNextFrame: false,
    });

    // Sync audio toggle & rain intensity immediately
    useEffect(() => {
      const audio = simRef.current.audio;
      if (audio) {
        audio.setEnabled(soundEnabled);
        audio.setRainIntensity(rainIntensity);
      }
    }, [soundEnabled, rainIntensity]);

    useImperativeHandle(ref, () => ({
      seekToTime(seconds: number) {
        simRef.current.filmTime = THREE.MathUtils.clamp(seconds, 0, FILM_DURATION_SEC);
      },
      setManualRust(value: number | null) {
        if (value !== null) {
          simRef.current.rustProgress = THREE.MathUtils.clamp(value, 0, 1);
        }
      },
      restartFilm() {
        simRef.current.filmTime = 0;
        simRef.current.walkPhase = 0;
        simRef.current.distanceWalked = 0;
        simRef.current.snapCameraNextFrame = true;
        resetWalkEventTracker();
      },
      async startVideoRecording(format: ExportFormat) {
        const sim = simRef.current;
        if (!sim.canvas || sim.isRecording || sim.isFinalizingExport) return false;

        try {
          // Reset film to 00:00 so the exported 1.5-minute video captures the full walk -> rust -> zoom-in story
          sim.filmTime = 0;
          sim.walkPhase = 0;
          sim.distanceWalked = 0;
          sim.snapCameraNextFrame = true;
          resetWalkEventTracker();

          const audioStream = sim.audio?.isEnabled() ? sim.audio.getAudioStream() : null;

          const session = await createVideoRecorderSession({
            canvas: sim.canvas,
            audioStream,
            format,
            aspectPreset: propsRef.current.aspectPreset,
            onComplete: (url, mime, completedFormat, completedPreset) => {
              sim.isRecording = false;
              sim.isFinalizingExport = false;
              sim.recordingFormat = null;
              sim.recorderSession = null;
              propsRef.current.onRecordingComplete(url, mime, completedFormat, completedPreset);
            },
            onError: (msg) => {
              sim.isRecording = false;
              sim.isFinalizingExport = false;
              sim.recordingFormat = null;
              sim.recorderSession = null;
              propsRef.current.onRecordingError(msg);
            },
          });

          if (!session) return false;

          sim.recorderSession = session;
          sim.recordingFormat = format;
          sim.isRecording = true;
          sim.isFinalizingExport = false;
          sim.recordStartElapsed = sim.elapsed;
          sim.recordElapsed = 0;
          return true;
        } catch {
          sim.isRecording = false;
          sim.isFinalizingExport = false;
          sim.recordingFormat = null;
          sim.recorderSession = null;
          propsRef.current.onRecordingError('לא ניתן להתחיל הקלטת וידאו במכשיר זה.');
          return false;
        }
      },
      stopVideoRecording() {
        const sim = simRef.current;
        if (sim.recorderSession && sim.isRecording && !sim.isFinalizingExport) {
          sim.isRecording = false;
          sim.isFinalizingExport = true;
          sim.recorderSession.stop();
        }
      },
    }));

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      // Software WebGL detection (SwiftShader / llvmpipe / WARP) — adjusts rendering cost only
      const isSoftwareGl = (() => {
        try {
          const probe = document.createElement('canvas');
          const gl = probe.getContext('webgl2');
          if (!gl) return true;
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
          const gpu = String(gl.getParameter(param));
          gl.getExtension('WEBGL_lose_context')?.loseContext();
          return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
        } catch {
          return true;
        }
      })();

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: false,
        });
      } catch {
        propsRef.current.onWebglError('WebGL אינו זמין בדפדפן זה.');
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      const canvas = renderer.domElement;
      canvas.style.display = 'block';
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      container.innerHTML = '';
      container.appendChild(canvas);
      simRef.current.canvas = canvas;

      // WebGL context lost / restored handling
      const handleContextLost = (e: Event) => {
        e.preventDefault();
      };
      canvas.addEventListener('webglcontextlost', handleContextLost);

      // Scene + moody rainy iron-charcoal Tel Aviv midnight fog
      const scene = new THREE.Scene();
      const skyColor = new THREE.Color(0x0a0a0b);
      scene.background = skyColor;
      scene.fog = new THREE.FogExp2(0x0a0a0b, 0.058);

      // Mandatory Studio Environment Reflections via RoomEnvironment (keeps silver wire bright & crisp!)
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envRT.texture;
      scene.environmentIntensity = 0.72;
      pmremGenerator.dispose();

      // Camera & OrbitControls (responsive vertical FOV so portrait Instagram framing keeps character + storefronts full)
      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      const initAspect = width / Math.max(height, 1);
      const camera = new THREE.PerspectiveCamera(
        computeResponsiveFov(initAspect),
        initAspect,
        0.08,
        90
      );
      camera.position.set(2.08, 1.13, 1.74);

      const controls = new OrbitControls(camera, canvas);
      controls.target.set(0, 1.06, 0.06);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.07;
      controls.minDistance = 0.8;
      controls.maxDistance = 4.4;
      controls.maxPolarAngle = Math.PI * 0.49;
      controls.minPolarAngle = 0.15;
      controls.update();

      // If user drags or zooms manually, smoothly switch to free orbit mode so camera never fights them
      const onControlStart = () => {
        if (propsRef.current.cameraMode !== 'free') {
          propsRef.current.onCameraModeChange('free');
        }
      };
      controls.addEventListener('start', onControlStart);

      // Iron-matched 3-Point Storm Lighting Rig (charcoal-gray overcast + muted warm umber key)
      const hemiLight = new THREE.HemisphereLight(0x787673, 0x1a1512, 0.92);
      scene.add(hemiLight);

      // Muted warm sepia-iron directional key light
      const keyLight = new THREE.DirectionalLight(0xd9c2a8, 1.95);
      keyLight.position.set(3.8, 6.2, 3.6);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 18;
      keyLight.shadow.camera.left = -2.8;
      keyLight.shadow.camera.right = 2.8;
      keyLight.shadow.camera.top = 3.2;
      keyLight.shadow.camera.bottom = -1.2;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight);

      // Cool ash-gray metallic rim light from behind to etch the iron silhouette against dark rain
      const rimLight = new THREE.DirectionalLight(0x9ea2a6, 1.8);
      rimLight.position.set(-3.4, 3.8, -4.2);
      scene.add(rimLight);

      // Build oxidizing wire materials, exact wire sculpture character, and rainy street environment
      const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
      const wireMaterials = createOxidizingWireMaterials(maxAnisotropy);
      const character = createWireCharacter(wireMaterials);
      scene.add(character.root);

      const rainEnv = createRainEnvironment(maxAnisotropy);
      scene.add(rainEnv.group);

      // Procedural audio engine
      const audio = new RainSoundEngine();
      simRef.current.audio = audio;

      // Pre-warm shaders on hardware GPUs
      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      // Resize handler (handles both window resize and Instagram/Widescreen container aspect switches)
      const handleResize = () => {
        if (!container) return;
        const w = Math.max(container.clientWidth, 1);
        const h = Math.max(container.clientHeight, 1);
        const aspect = w / h;
        camera.aspect = aspect;
        camera.fov = computeResponsiveFov(aspect);
        camera.updateProjectionMatrix();

        // Keep WebGL backing store crisp enough for full 1080px Instagram exports without overloading software GL
        const preset = VIDEO_ASPECT_PRESETS[propsRef.current.aspectPreset];
        const neededDpr = Math.max(window.devicePixelRatio || 1, preset.width / w);
        renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(neededDpr, 2.5));
        renderer.setSize(w, h, false);
      };
      handleResize();
      window.addEventListener('resize', handleResize);
      const resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(container);

      // Continuous loop with software-WebGL fence pacing (`afterDraw`)
      let disposed = false;
      let frameId = 0;
      let lastNow = performance.now();
      let lastUiPush = 0;

      function afterDraw(cb: () => void) {
        if (disposed) return;
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      function tick() {
        if (disposed) return;
        const now = performance.now();
        const dt = Math.min((now - lastNow) / 1000, 0.08);
        lastNow = now;

        const p = propsRef.current;
        const sim = simRef.current;
        sim.elapsed += dt;

        // Advance film timeline when playing (or recording)
        const activePlay = p.isPlaying || sim.isRecording;
        if (activePlay) {
          sim.filmTime += dt;
          if (sim.isRecording) {
            sim.recordElapsed = sim.elapsed - sim.recordStartElapsed;
            // Automatically finish recording cleanly right at the end of the 90s film
            if (sim.filmTime >= FILM_DURATION_SEC) {
              sim.filmTime = FILM_DURATION_SEC;
              if (sim.recorderSession && !sim.isFinalizingExport) {
                sim.isRecording = false;
                sim.isFinalizingExport = true;
                sim.recorderSession.stop();
              }
            }
          } else if (sim.filmTime >= FILM_DURATION_SEC) {
            // Restart unique street sequence cleanly when playback loops
            sim.filmTime = sim.filmTime % FILM_DURATION_SEC;
            sim.distanceWalked = 0;
          }
        }

        // Compute rust progression from timeline (non-linear organic oxidation curve) or manual override
        const tNorm = sim.filmTime / FILM_DURATION_SEC;
        let rustTarget: number;
        if (p.manualRustOverride !== null && !sim.isRecording) {
          rustTarget = p.manualRustOverride;
        } else {
          // Starts clean raw iron for first ~4s, oxidizes gradually across 1.5 minutes, peaking before the zoom-in finale
          rustTarget = THREE.MathUtils.smoothstep(tNorm, 0.04, 0.94);
          // Heavier rain slightly accelerates visible oxidation curve
          rustTarget = Math.pow(rustTarget, THREE.MathUtils.lerp(1.12, 0.85, p.rainIntensity));
        }
        sim.rustProgress = THREE.MathUtils.damp(sim.rustProgress, rustTarget, 7, dt);

        // Update PBR rust shader uniforms, killing metallic gloss and ramping crust pitting as rust intensifies!
        const rProg = sim.rustProgress;
        wireMaterials.uniforms.uRustProgress.value = rProg;
        wireMaterials.uniforms.uWetness.value = 0.45 + p.rainIntensity * 0.55;
        wireMaterials.uniforms.uTime.value = sim.elapsed;
        const glossDecay = 1.0 - THREE.MathUtils.smoothstep(rProg, 0.15, 0.88) * 0.92;
        wireMaterials.primarySteel.clearcoat = (0.35 + p.rainIntensity * 0.45) * glossDecay;
        wireMaterials.bindingWire.clearcoat = (0.25 + p.rainIntensity * 0.3) * glossDecay;
        wireMaterials.primarySteel.bumpScale = THREE.MathUtils.lerp(0.009, 0.044, rProg);
        wireMaterials.bindingWire.bumpScale = THREE.MathUtils.lerp(0.012, 0.052, rProg);
        wireMaterials.primarySteel.envMapIntensity = THREE.MathUtils.lerp(1.25, 0.34, rProg);
        wireMaterials.bindingWire.envMapIntensity = THREE.MathUtils.lerp(1.05, 0.28, rProg);

        // Advance walk kinematics (slows naturally as joints corrode)
        const walkEvents = updateWireCharacterWalk(character, sim.walkPhase, sim.rustProgress);
        if (activePlay) {
          const cycleRadPerSec = walkEvents.strideSpeed * 3.15;
          sim.walkPhase += cycleRadPerSec * dt;
          // Forward world speed synchronized with leg stride length so feet don't skate
          sim.distanceWalked += walkEvents.strideSpeed * 0.88 * dt;
        }

        // Trigger puddle ripples & sound on exact foot strikes
        if (activePlay && walkEvents.leftFootStrike) {
          character.leftFoot.getWorldPosition(_footWorld);
          rainEnv.spawnFootstepSplash(_footWorld.x, _footWorld.z);
          audio.triggerFootstep(sim.rustProgress);
        }
        if (activePlay && walkEvents.rightFootStrike) {
          character.rightFoot.getWorldPosition(_footWorld);
          rainEnv.spawnFootstepSplash(_footWorld.x, _footWorld.z);
          audio.triggerFootstep(sim.rustProgress);
        }

        // Update rain streaks, streetlamps, puddle ripples & dripping rust droplets
        rainEnv.update(
          activePlay ? dt : dt * 0.35,
          sim.elapsed,
          sim.distanceWalked,
          p.rainIntensity,
          sim.rustProgress,
          character.dripAnchors
        );

        // Smooth damped cinematic camera choreography (unless in free OrbitControls mode)
        if (p.cameraMode !== 'free') {
          if (p.cameraMode === 'director') {
            computeDirectorShot(tNorm, _camGoalPos, _camGoalTarget);
          } else {
            computePresetShot(p.cameraMode, _camGoalPos, _camGoalTarget);
          }
          // Subtle steadicam breathing micro-sway in director mode
          if (p.cameraMode === 'director') {
            _camGoalPos.y += Math.sin(sim.elapsed * 0.72) * 0.015;
            _camGoalPos.z += Math.cos(sim.elapsed * 0.54) * 0.016;
          }
          if (sim.snapCameraNextFrame) {
            sim.snapCameraNextFrame = false;
            camera.position.copy(_camGoalPos);
            controls.target.copy(_camGoalTarget);
          } else {
            const dampLambda = 3.2;
            camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoalPos.x, dampLambda, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoalPos.y, dampLambda, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoalPos.z, dampLambda, dt);
            controls.target.x = THREE.MathUtils.damp(controls.target.x, _camGoalTarget.x, dampLambda, dt);
            controls.target.y = THREE.MathUtils.damp(controls.target.y, _camGoalTarget.y, dampLambda, dt);
            controls.target.z = THREE.MathUtils.damp(controls.target.z, _camGoalTarget.z, dampLambda, dt);
          }
        }
        controls.update();

        renderer.render(scene, camera);

        // Capture frame synchronously for WebCodecs MP4 encoder when active
        if (sim.isRecording && sim.recorderSession) {
          sim.recorderSession.captureFrame(sim.recordElapsed);
        }

        // Push lightweight UI state ~12 times/sec (avoids unnecessary React re-renders)
        if (now - lastUiPush > 80) {
          lastUiPush = now;
          p.onTickState({
            filmTime: sim.filmTime,
            rustProgress: sim.rustProgress,
            isPlaying: activePlay,
            isRecording: sim.isRecording,
            isFinalizingExport: sim.isFinalizingExport,
            recordingFormat: sim.recordingFormat,
            recordElapsed: sim.recordElapsed,
          });
        }

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = requestAnimationFrame(tick);
        }
      }

      tick();

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        window.removeEventListener('resize', handleResize);
        resizeObserver.disconnect();
        canvas.removeEventListener('webglcontextlost', handleContextLost);
        controls.removeEventListener('start', onControlStart);
        controls.dispose();
        if (simRef.current.recorderSession) {
          simRef.current.recorderSession.abort();
          simRef.current.recorderSession = null;
        }
        audio.dispose();
        character.dispose();
        rainEnv.dispose();
        wireMaterials.dispose();
        envRT.dispose();
        renderer.dispose();
        simRef.current.canvas = null;
        simRef.current.audio = null;
      };
    }, []);

    return <div ref={mountRef} className="w-full h-full relative select-none" />;
  }
);
