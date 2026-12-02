import * as THREE from 'three';

export interface RustUniforms {
  uRustProgress: { value: number };
  uWetness: { value: number };
  uTime: { value: number };
}

export interface WireMaterialBundle {
  primarySteel: THREE.MeshPhysicalMaterial;
  bindingWire: THREE.MeshPhysicalMaterial;
  uniforms: RustUniforms;
  dispose: () => void;
}

function createBrushedMetalMaps(maxAnisotropy: number): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 256;

  // Brushed longitudinal wire micro-scratches & tiny corrosion pits
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Longitudinal drawn-wire grain lines
  for (let i = 0; i < 420; i++) {
    const y = Math.random() * size;
    const v = Math.floor(105 + Math.random() * 50);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(0, y, size, 1 + Math.random() * 1.4);
  }
  // Micro pitting speckles for oxidation texture
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 0.7 + Math.random() * 1.8;
    const v = Math.random() > 0.5 ? 165 : 88;
    bCtx.fillStyle = `rgba(${v},${v},${v},0.45)`;
    bCtx.beginPath();
    bCtx.arc(x, y, r, 0, Math.PI * 2);
    bCtx.fill();
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(8, 2);
  bumpMap.anisotropy = maxAnisotropy;

  // Roughness map (linear data)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#585858';
  rCtx.fillRect(0, 0, size, size);
  for (let i = 0; i < 500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const w = 12 + Math.random() * 60;
    const v = Math.floor(55 + Math.random() * 75);
    rCtx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    rCtx.fillRect(x, y, w, 1.5);
  }

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(8, 2);
  roughnessMap.anisotropy = maxAnisotropy;

  return { bumpMap, roughnessMap };
}

function attachRustShader(
  material: THREE.MeshPhysicalMaterial,
  uniforms: RustUniforms,
  rustBias: number,
  cacheKey: string
) {
  material.customProgramCacheKey = () => cacheKey;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRustProgress = uniforms.uRustProgress;
    shader.uniforms.uWetness = uniforms.uWetness;
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uRustBias = { value: rustBias };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uRustProgress;
        uniform float uRustBias;
        varying vec3 vRustLocalPos;
        varying vec3 vRustWorldNormal;
        varying vec3 vRustWorldPos;

        float vRustHash(vec3 p) {
          p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        float vRustNoise(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(
              mix(vRustHash(i + vec3(0.0, 0.0, 0.0)), vRustHash(i + vec3(1.0, 0.0, 0.0)), f.x),
              mix(vRustHash(i + vec3(0.0, 1.0, 0.0)), vRustHash(i + vec3(1.0, 1.0, 0.0)), f.x),
              f.y
            ),
            mix(
              mix(vRustHash(i + vec3(0.0, 0.0, 1.0)), vRustHash(i + vec3(1.0, 0.0, 1.0)), f.x),
              mix(vRustHash(i + vec3(0.0, 1.0, 1.0)), vRustHash(i + vec3(1.0, 1.0, 1.0)), f.x),
              f.y
            ),
            f.z
          );
        }`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRustLocalPos = position;
        // Heavy corrosion physically swells, pits, and blisters the iron wire into uneven rust scale!
        float crustStage = smoothstep(0.22, 0.98, uRustProgress);
        if (crustStage > 0.001) {
          float nCrustA = vRustNoise(position * 26.0);
          float nCrustB = vRustNoise(position * 68.0);
          float blister = (nCrustA * 0.65 + nCrustB * 0.35) - 0.32;
          // Outward crusty oxide buildup + pitted corrosion cavities
          float disp = blister * 0.0034 * crustStage * (1.0 + uRustBias * 1.4);
          transformed += objectNormal * disp;
        }`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 rustWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          rustWp = instanceMatrix * rustWp;
        #endif
        rustWp = modelMatrix * rustWp;
        vRustWorldPos = rustWp.xyz;
        vRustWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uRustProgress;
        uniform float uWetness;
        uniform float uTime;
        uniform float uRustBias;
        varying vec3 vRustLocalPos;
        varying vec3 vRustWorldNormal;
        varying vec3 vRustWorldPos;

        float rustHash(vec3 p) {
          p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        float rustNoise(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(
              mix(rustHash(i + vec3(0.0, 0.0, 0.0)), rustHash(i + vec3(1.0, 0.0, 0.0)), f.x),
              mix(rustHash(i + vec3(0.0, 1.0, 0.0)), rustHash(i + vec3(1.0, 1.0, 0.0)), f.x),
              f.y
            ),
            mix(
              mix(rustHash(i + vec3(0.0, 0.0, 1.0)), rustHash(i + vec3(1.0, 0.0, 1.0)), f.x),
              mix(rustHash(i + vec3(0.0, 1.0, 1.0)), rustHash(i + vec3(1.0, 1.0, 1.0)), f.x),
              f.y
            ),
            f.z
          );
        }

        float rustFbm(vec3 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * rustNoise(p);
            p = p * 2.07 + vec3(13.1, 7.7, 5.3);
            a *= 0.5;
          }
          return v;
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 sampleCoord = vRustLocalPos * 8.5 + vec3(0.0, vRustWorldPos.y * 0.7, 0.0);
        float nLarge = rustFbm(sampleCoord);
        float nFine = rustNoise(vRustLocalPos * 42.0);
        float nPit = rustNoise(vRustLocalPos * 85.0);
        // Rain drips down vertically creating long oxidized runoff streaks
        float nStreak = rustNoise(vec3(vRustLocalPos.x * 24.0, vRustLocalPos.y * 4.2, vRustLocalPos.z * 24.0));

        // Upward-facing wires catch rain faster and rust earlier
        float rainExposure = clamp(vRustWorldNormal.y * 0.26 + 0.16, -0.14, 0.38);
        float rustField = nLarge * 0.54 + nStreak * 0.24 + nFine * 0.22 + rainExposure + uRustBias;

        // Aggressive oxidation sweep: starts gleaming raw iron, reaches 100% total heavy encrustation well before finale!
        float rustThreshold = mix(1.26, -0.58, pow(uRustProgress, 0.88));
        float rustMask = smoothstep(rustThreshold - 0.16, rustThreshold + 0.14, rustField);
        // Guarantee complete heavy rust coverage across every wire by high rustProgress
        rustMask = clamp(max(rustMask, smoothstep(0.68, 0.94, uRustProgress)), 0.0, 1.0);
        float tarnishHalo = smoothstep(rustThreshold - 0.36, rustThreshold - 0.04, rustField) * (1.0 - rustMask * 0.9);

        // Deeply corroded authentic iron-oxide rust palette (dark flaky scale -> heavy rust brown -> sienna crust -> powdery ochre-rust)
        vec3 charredScale = vec3(0.14, 0.052, 0.025);
        vec3 heavyUmberRust = vec3(0.46, 0.165, 0.052);
        vec3 crustySienna = vec3(0.68, 0.255, 0.072);
        vec3 powderyOchre = vec3(0.79, 0.365, 0.105);
        vec3 dampTarnish = vec3(0.18, 0.15, 0.13);

        // Layer thick rust scale, flaking crust, and powdery orange-brown oxidation dust as rust deepens
        float heavyStage = smoothstep(0.35, 0.98, uRustProgress);
        float flakePattern = nLarge * 0.62 + nFine * 0.38;
        vec3 rustColor = mix(charredScale, heavyUmberRust, smoothstep(0.16, 0.56, flakePattern));
        rustColor = mix(rustColor, crustySienna, smoothstep(0.42, 0.78, nFine * 0.55 + nStreak * 0.45) * (0.45 + heavyStage * 0.55));
        rustColor = mix(rustColor, powderyOchre, smoothstep(0.56, 0.86, nPit * 0.55 + nLarge * 0.45) * heavyStage * 0.92);

        // Dark corroded pits eaten into the iron at heavy rust
        float pitDarken = smoothstep(0.74, 0.94, nPit) * heavyStage * 0.48;
        rustColor *= (1.0 - pitDarken);

        // Subtle wet sheen darkening without washing out the vivid rust crust
        rustColor *= mix(1.0, 0.88, uWetness * 0.45);

        // Bare steel tarnishes before being completely overtaken by thick rust
        vec3 steelCol = diffuseColor.rgb * mix(1.0, 0.86, uWetness * 0.45);
        steelCol = mix(steelCol, dampTarnish, tarnishHalo * 0.72 * smoothstep(0.02, 0.16, uRustProgress));
        diffuseColor.rgb = mix(steelCol, rustColor, rustMask);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // Heavily rusted crust becomes completely matte, chalky, and granular
        float rustRoughTarget = clamp(0.92 + (nPit - 0.5) * 0.14 - uWetness * 0.05, 0.84, 1.0);
        roughnessFactor = mix(roughnessFactor, rustRoughTarget, rustMask);`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        // Completely strips metallic luster as iron turns to non-metallic iron oxide
        metalnessFactor = mix(metalnessFactor, 0.0, smoothstep(0.06, 0.48, rustMask));`
      );
  };
}

export function createOxidizingWireMaterials(maxAnisotropy: number): WireMaterialBundle {
  const uniforms: RustUniforms = {
    uRustProgress: { value: 0 },
    uWetness: { value: 0.85 },
    uTime: { value: 0 },
  };

  const { bumpMap, roughnessMap } = createBrushedMetalMaps(maxAnisotropy);

  // Primary drawn iron wire (raw smoky gray-iron -> heavily encrusted matte oxide)
  const primarySteel = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xa6a8ab),
    metalness: 0.92,
    roughness: 0.28,
    roughnessMap,
    bumpMap,
    bumpScale: 0.009,
    clearcoat: 0.58,
    clearcoatRoughness: 0.16,
    envMapIntensity: 1.25,
  });

  // Joint binding / inner coil wire (darker charred iron, oxidizes even faster & thicker)
  const bindingWire = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x6e7073),
    metalness: 0.8,
    roughness: 0.54,
    roughnessMap,
    bumpMap,
    bumpScale: 0.012,
    clearcoat: 0.4,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.05,
  });

  attachRustShader(primarySteel, uniforms, 0.0, 'oxidizing-wire-primary-v2');
  // Crevices & bindings oxidize earlier and crust thicker than smooth wire
  attachRustShader(bindingWire, uniforms, 0.14, 'oxidizing-wire-binding-v2');

  return {
    primarySteel,
    bindingWire,
    uniforms,
    dispose: () => {
      primarySteel.dispose();
      bindingWire.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}
