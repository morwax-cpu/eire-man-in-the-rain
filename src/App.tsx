import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Download,
  Film,
  Image as ImageIcon,
  Pause,
  Play,
  RotateCcw,
  Square,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  CameraMode,
  ExportFormat,
  FILM_DURATION_SEC,
  RainRustStage,
  RainRustStageHandle,
  StageStateSnapshot,
  VIDEO_ASPECT_PRESETS,
  VideoAspectPresetId,
} from './scene/RainRustStage';

const ASPECT_PRESET_ORDER: VideoAspectPresetId[] = [
  'ig-post',
  'ig-reels',
  'ig-square',
  'wide',
];

const REFERENCE_IMAGE_URL =
  '/assets/aistudio/84ecfe3f-45e9-44ed-a0cb-ead43169282a_1bd8c8bd.jpg';

function formatTimecode(sec: number): string {
  const clamped = Math.max(0, Math.min(FILM_DURATION_SEC, sec));
  const m = Math.floor(clamped / 60);
  const s = Math.floor(clamped % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getOxidationStageLabel(rust: number): string {
  if (rust < 0.14) return 'פלדה מבריקה';
  if (rust < 0.42) return 'לחות והכתמה ראשונית';
  if (rust < 0.74) return 'חלודה מתפשטת';
  return 'קורוזיה מלאה';
}

const CAMERA_OPTIONS: { id: CameraMode; label: string }[] = [
  { id: 'director', label: 'סרטון (ימין + זום)' },
  { id: 'profile', label: 'צד ימין קבוע' },
  { id: 'closeup', label: 'תקריב ימין' },
  { id: 'free', label: 'חופשי' },
];

export default function App() {
  const stageRef = useRef<RainRustStageHandle | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [cameraMode, setCameraMode] = useState<CameraMode>('director');
  const [aspectPreset, setAspectPreset] = useState<VideoAspectPresetId>('ig-post');
  const [rainIntensity, setRainIntensity] = useState<number>(0.85);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [manualRust, setManualRust] = useState<number | null>(null);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [showReference, setShowReference] = useState(false);
  const [refImgError, setRefImgError] = useState(false);

  const [stageSnap, setStageSnap] = useState<StageStateSnapshot>({
    filmTime: 0,
    rustProgress: 0,
    isPlaying: true,
    isRecording: false,
    isFinalizingExport: false,
    recordingFormat: null,
    recordElapsed: 0,
  });

  const [exportedVideo, setExportedVideo] = useState<{
    url: string;
    mime: string;
    format: ExportFormat;
    aspectPreset: VideoAspectPresetId;
  } | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Keyboard shortcuts: Space (play/pause), H (hide/show controls)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      } else if (e.key === 'h' || e.key === 'H' || e.key === 'י') {
        setHudCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Revoke old video blob URL on unmount or replacement
  useEffect(() => {
    return () => {
      if (exportedVideo?.url) {
        URL.revokeObjectURL(exportedVideo.url);
      }
    };
  }, [exportedVideo]);

  const handleTickState = useCallback((snap: StageStateSnapshot) => {
    setStageSnap(snap);
  }, []);

  const handleTimelineScrub = (val: number) => {
    setManualRust(null);
    stageRef.current?.seekToTime(val);
    setStageSnap((prev) => ({ ...prev, filmTime: val }));
  };

  const handleRustScrub = (val: number) => {
    setManualRust(val);
    stageRef.current?.setManualRust(val);
    setStageSnap((prev) => ({ ...prev, rustProgress: val }));
  };

  const handleRestart = () => {
    setManualRust(null);
    stageRef.current?.restartFilm();
    setIsPlaying(true);
  };

  const handleStartOrStopExport = async (format: ExportFormat) => {
    setErrorBanner(null);
    if (stageSnap.isFinalizingExport) return;
    if (stageSnap.isRecording) {
      stageRef.current?.stopVideoRecording();
      setStageSnap((prev) => ({
        ...prev,
        isRecording: false,
        isFinalizingExport: true,
      }));
      return;
    }

    setManualRust(null);
    setCameraMode('director');
    setIsPlaying(true);
    const started = await stageRef.current?.startVideoRecording(format);
    if (started) {
      setStageSnap((prev) => ({
        ...prev,
        isRecording: true,
        isFinalizingExport: false,
        recordingFormat: format,
        recordElapsed: 0,
        filmTime: 0,
      }));
    }
  };

  const handleStopRecording = () => {
    if (stageSnap.isRecording && !stageSnap.isFinalizingExport) {
      stageRef.current?.stopVideoRecording();
      setStageSnap((prev) => ({
        ...prev,
        isRecording: false,
        isFinalizingExport: true,
      }));
    }
  };

  const handleRecordingComplete = useCallback(
    (
      url: string,
      mime: string,
      format: ExportFormat,
      completedPreset: VideoAspectPresetId
    ) => {
      setStageSnap((prev) => ({
        ...prev,
        isRecording: false,
        isFinalizingExport: false,
        recordingFormat: null,
      }));
      setExportedVideo((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return { url, mime, format, aspectPreset: completedPreset };
      });
    },
    []
  );

  const handleRecordingError = useCallback((msg: string) => {
    setStageSnap((prev) => ({
      ...prev,
      isRecording: false,
      isFinalizingExport: false,
      recordingFormat: null,
    }));
    setErrorBanner(msg);
  }, []);

  const handleDownloadVideo = () => {
    if (!exportedVideo) return;
    const ext = exportedVideo.format === 'mp4' ? 'mp4' : 'webm';
    const tag = VIDEO_ASPECT_PRESETS[exportedVideo.aspectPreset].filenameTag;
    const a = document.createElement('a');
    a.href = exportedVideo.url;
    a.download = `levinsky-wire-rain-${tag}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const rustPct = Math.round(stageSnap.rustProgress * 100);
  const stageLabel = getOxidationStageLabel(stageSnap.rustProgress);
  const activePreset = VIDEO_ASPECT_PRESETS[aspectPreset];
  const isInstagramMode = aspectPreset !== 'wide';

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#080809] text-[#e2dfdb]" dir="rtl">
      {/* 3D WebGL Cinema Stage — Single persistent WebGL instance across Instagram & Widescreen ratios */}
      <div
        className={
          isInstagramMode
            ? `absolute inset-0 flex items-center justify-center px-4 transition-[padding] duration-200 ${
                hudCollapsed ? 'pt-14 pb-9' : 'pt-15 pb-36'
              }`
            : 'absolute inset-0'
        }
      >
        <div
          className={
            isInstagramMode
              ? 'relative h-full max-w-full rounded-xl overflow-hidden border border-white/14 shadow-[0_24px_80px_rgba(0,0,0,0.85)] bg-[#0a0a0b]'
              : 'relative w-full h-full'
          }
          style={
            isInstagramMode
              ? { aspectRatio: `${activePreset.width} / ${activePreset.height}` }
              : undefined
          }
        >
          <RainRustStage
            ref={stageRef}
            isPlaying={isPlaying}
            cameraMode={cameraMode}
            aspectPreset={aspectPreset}
            rainIntensity={rainIntensity}
            soundEnabled={soundEnabled}
            manualRustOverride={manualRust}
            onTickState={handleTickState}
            onCameraModeChange={setCameraMode}
            onRecordingComplete={handleRecordingComplete}
            onRecordingError={handleRecordingError}
            onWebglError={handleRecordingError}
          />
          {isInstagramMode && (
            <div
              className="pointer-events-none absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-[#0c0b0b]/82 border border-white/12 text-[10px] font-mono tabular-nums text-stone-300"
              dir="ltr"
            >
              {activePreset.width}×{activePreset.height}
            </div>
          )}
        </div>
      </div>

      {/* Minimal Top Cinema Header (Unobtrusive, Zero Pills, Zero Pulsing Dots) */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-10 flex items-center justify-between gap-4 px-5 py-3.5">
        <div className="pointer-events-auto flex items-baseline gap-3 min-w-0">
          <h1
            className="text-base sm:text-lg font-semibold tracking-tight text-white whitespace-nowrap"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            חלודה בגשם
          </h1>
          <span className="hidden lg:inline text-xs text-stone-400 whitespace-nowrap truncate">
            שוק לוינסקי · {activePreset.label} · {stageLabel}
          </span>
        </div>

        {/* Aspect Ratio Selector (Instagram Post 4:5 Default) */}
        <div className="pointer-events-auto flex items-center gap-0.5 p-0.5 rounded-lg bg-[#141312]/94 border border-white/12">
          {ASPECT_PRESET_ORDER.map((presetId) => {
            const preset = VIDEO_ASPECT_PRESETS[presetId];
            const isSelected = aspectPreset === presetId;
            return (
              <button
                key={presetId}
                type="button"
                disabled={stageSnap.isRecording || stageSnap.isFinalizingExport}
                onClick={() => setAspectPreset(presetId)}
                title={preset.description}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                  isSelected
                    ? 'bg-[#8a4d2c] text-white'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                {preset.shortLabel}
              </button>
            );
          })}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowReference((v) => !v)}
            className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showReference
                ? 'bg-[#221f1d] text-white border-white/25'
                : 'bg-[#121110]/92 text-stone-300 border-white/10 hover:text-white hover:border-white/20'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">דמות המקור</span>
          </button>

          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={soundEnabled ? 'השתק סאונד גשם' : 'הפעל סאונד גשם'}
            className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              soundEnabled
                ? 'bg-[#221f1d] text-white border-[#8c5234]/70'
                : 'bg-[#121110]/92 text-stone-300 border-white/10 hover:text-white hover:border-white/20'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#b87b56]" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{soundEnabled ? 'סאונד פעיל' : 'הפעל סאונד'}</span>
          </button>
        </div>
      </header>

      {/* Error Toast if WebGL or Recorder fails */}
      {errorBanner && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-4 py-2.5 rounded-lg bg-[#2a1410] border border-[#c85a28]/50 text-sm text-[#f7d5c8]">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-[#f7d5c8]/70 hover:text-white cursor-pointer"
            aria-label="סגור הודעה"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Optional Reference Turnaround Sheet Panel (Only visible when user toggles "דמות המקור") */}
      {showReference && (
        <div className="absolute top-18 left-6 z-20 w-[min(460px,calc(100vw-3rem))] rounded-xl bg-[#0e131b]/95 border border-white/14 p-4 shadow-2xl">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-xs font-medium text-slate-200">
              דמות המקור שהועלתה (4 זוויות)
            </span>
            <button
              type="button"
              onClick={() => setShowReference(false)}
              className="p-1 text-slate-400 hover:text-white transition-colors cursor-pointer"
              aria-label="סגור תמונת מקור"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {refImgError ? (
            <div className="h-32 rounded-lg bg-[#161c26] flex items-center justify-center text-xs text-slate-400">
              תמונת המקור לא זמינה לתצוגה
            </div>
          ) : (
            <img
              src={REFERENCE_IMAGE_URL}
              alt="גיליון זוויות של דמות התיל המקורית"
              referrerPolicy="no-referrer"
              onError={() => setRefImgError(true)}
              className="w-full h-auto rounded-lg border border-white/10 bg-[#e6e6e6] object-contain"
            />
          )}
        </div>
      )}

      {/* Recording / Finalizing Banner (clean static typography, zero pulsing dots) */}
      {(stageSnap.isRecording || stageSnap.isFinalizingExport) && (
        <div className="absolute top-18 right-1/2 translate-x-1/2 z-20 flex items-center gap-4 px-4 py-2 rounded-lg bg-[#181210]/95 border border-[#c85a28]/70 text-xs text-slate-100">
          <span className="font-medium text-[#ef8a5b]">
            {stageSnap.isFinalizingExport
              ? `מעבד קובץ ${stageSnap.recordingFormat === 'mp4' ? 'MP4' : 'WebM'}...`
              : `מקליט ${stageSnap.recordingFormat === 'mp4' ? 'MP4' : 'WebM'}`}
          </span>
          <span className="font-mono tabular-nums text-slate-200" dir="ltr">
            {formatTimecode(stageSnap.filmTime)} / {formatTimecode(FILM_DURATION_SEC)}
          </span>
          {!stageSnap.isFinalizingExport && (
            <button
              type="button"
              onClick={handleStopRecording}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#c85a28] hover:bg-[#d86934] text-white font-medium transition-colors cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>עצור ושמור {stageSnap.recordingFormat === 'mp4' ? 'MP4' : 'WebM'}</span>
            </button>
          )}
        </div>
      )}

      {/* Unified Collapsible Bottom Cinema Dock (Zero Viewport Occlusion, No backdrop-filter) */}
      <div
        className="fixed bottom-4 left-1/2 z-20 w-[min(920px,94vw)] transition-transform duration-200 ease-out"
        style={{
          transform: hudCollapsed
            ? 'translate(-50%, calc(100% - 26px))'
            : 'translate(-50%, 0)',
        }}
      >
        {/* Collapse / Expand Handle */}
        <div className="flex justify-center mb-1.5">
          <button
            type="button"
            onClick={() => setHudCollapsed((c) => !c)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-t-lg rounded-b-sm bg-[#141312]/94 border border-white/12 text-[11px] font-medium text-stone-300 hover:text-white transition-colors cursor-pointer"
          >
            {hudCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>הצג פקדים</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>הסתר פקדים</span>
              </>
            )}
          </button>
        </div>

        {/* Main Solid Dark Iron-Charcoal Cinema Dock */}
        <div className="rounded-xl bg-[#121110]/94 border border-white/12 px-4 py-3.5 shadow-2xl">
          {/* Row 1: Playback + 24s Film Timeline Scrubber */}
          <div className="flex items-center gap-3 mb-3">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              disabled={stageSnap.isRecording}
              aria-label={isPlaying ? 'השהה סרטון' : 'נגן סרטון'}
              className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/16 disabled:opacity-45 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
            </button>

            <button
              type="button"
              onClick={handleRestart}
              disabled={stageSnap.isRecording}
              aria-label="התחל מהתחלה"
              title="התחל מהתחלה"
              className="w-9 h-9 rounded-lg bg-white/6 hover:bg-white/12 disabled:opacity-45 text-stone-300 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <div className="flex-1 flex flex-col gap-1 min-w-0">
              <div className="flex items-center justify-between text-[11px] text-stone-400">
                <span className="truncate">
                  {stageLabel} ·{' '}
                  <span className="font-mono tabular-nums text-[#b87b56] font-medium">
                    {rustPct}% חלודה
                  </span>
                </span>
                <span className="font-mono tabular-nums text-stone-300 shrink-0" dir="ltr">
                  {formatTimecode(stageSnap.filmTime)} / {formatTimecode(FILM_DURATION_SEC)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={FILM_DURATION_SEC}
                step={0.05}
                value={stageSnap.filmTime}
                disabled={stageSnap.isRecording}
                onChange={(e) => handleTimelineScrub(parseFloat(e.target.value))}
                aria-label="ציר זמן הסרטון"
                className="cinema-range w-full"
                dir="ltr"
              />
            </div>
          </div>

          {/* Row 2: Camera Presets | Rust & Rain Controls | Primary Export Video CTA */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-white/8">
            {/* Camera Mode Segmented Control */}
            <div className="flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5 text-stone-400 shrink-0 hidden sm:block" />
              <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#1c1a18] border border-white/8">
                {CAMERA_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCameraMode(opt.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      cameraMode === opt.id
                        ? 'bg-[#302c28] text-white'
                        : 'text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Rain Intensity & Direct Rust Scrub */}
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setRainIntensity((r) => (r > 0.65 ? 0.38 : 0.92))}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#1c1a18] border border-white/8 text-stone-200 hover:border-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CloudRain className="w-3.5 h-3.5 text-stone-300" />
                <span>{rainIntensity > 0.65 ? 'גשם סוער' : 'גשם קל'}</span>
              </button>

              <label className="hidden md:flex items-center gap-2 text-xs text-stone-400 whitespace-nowrap">
                <span>חלודה</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={stageSnap.rustProgress}
                  disabled={stageSnap.isRecording}
                  onChange={(e) => handleRustScrub(parseFloat(e.target.value))}
                  aria-label="רמת חלודה ידנית"
                  className="cinema-range w-24"
                  dir="ltr"
                />
              </label>
            </div>

            {/* Primary CTAs: Export MP4 & WebM */}
            <div className="flex items-center gap-2">
              {stageSnap.isRecording || stageSnap.isFinalizingExport ? (
                <button
                  type="button"
                  disabled={stageSnap.isFinalizingExport}
                  onClick={handleStopRecording}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#6e2d1a] hover:bg-[#823620] disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>
                    {stageSnap.isFinalizingExport
                      ? 'מעבד קובץ...'
                      : `עצור ושמור ${stageSnap.recordingFormat === 'mp4' ? 'MP4' : 'WebM'}`}
                  </span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void handleStartOrStopExport('mp4')}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#8a4d2c] hover:bg-[#9e5934] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>{isInstagramMode ? `ייצוא MP4 (${activePreset.shortLabel})` : 'ייצוא MP4'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStartOrStopExport('webm')}
                    title="הקלט והורד בפורמט WebM"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#1c1a18] hover:bg-[#2a2623] border border-white/10 text-stone-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5 text-stone-300" />
                    <span>WebM</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Exported Video Preview & Download Modal */}
      {exportedVideo && (
        <div className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-xl bg-[#10151e] border border-white/14 p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2
                  className="text-base font-semibold text-white"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  קובץ ה-{exportedVideo.format === 'mp4' ? 'MP4' : 'WebM'} מוכן להורדה
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {VIDEO_ASPECT_PRESETS[exportedVideo.aspectPreset].label} ·{' '}
                  {VIDEO_ASPECT_PRESETS[exportedVideo.aspectPreset].width}×
                  {VIDEO_ASPECT_PRESETS[exportedVideo.aspectPreset].height} ·{' '}
                  {exportedVideo.format === 'mp4' ? 'MP4 (H.264)' : 'WebM'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExportedVideo(null)}
                className="p-1.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
                aria-label="סגור חלון הורדה"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-lg overflow-hidden bg-black border border-white/10 mb-4">
              <video
                src={exportedVideo.url}
                controls
                autoPlay
                loop
                playsInline
                className="w-full max-h-[55vh] object-contain"
              />
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setExportedVideo(null)}
                className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white rounded-lg border border-white/12 transition-colors cursor-pointer"
              >
                חזור לסצנה
              </button>
              <button
                type="button"
                onClick={handleDownloadVideo}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#c85a28] hover:bg-[#d96733] rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>הורד קובץ {exportedVideo.format === 'mp4' ? 'MP4' : 'WebM'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
