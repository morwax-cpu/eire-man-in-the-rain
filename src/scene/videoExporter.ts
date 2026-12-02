import { ArrayBufferTarget, Muxer } from 'mp4-muxer';

export type ExportFormat = 'mp4' | 'webm';
export type VideoAspectPresetId = 'ig-post' | 'ig-reels' | 'ig-square' | 'wide';

export interface VideoAspectPreset {
  id: VideoAspectPresetId;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  ratio: number;
  filenameTag: string;
  description: string;
}

export const VIDEO_ASPECT_PRESETS: Record<VideoAspectPresetId, VideoAspectPreset> = {
  'ig-post': {
    id: 'ig-post',
    label: 'פוסט אינסטגרם (4:5)',
    shortLabel: 'פוסט 4:5',
    width: 1080,
    height: 1350,
    ratio: 4 / 5,
    filenameTag: 'instagram-post-4x5',
    description: '1080×1350 · פורמט אידיאלי לפוסט באינסטגרם',
  },
  'ig-reels': {
    id: 'ig-reels',
    label: 'רילס / סטורי (9:16)',
    shortLabel: 'רילס 9:16',
    width: 1080,
    height: 1920,
    ratio: 9 / 16,
    filenameTag: 'instagram-reels-9x16',
    description: '1080×1920 · אנכי מלא לרילס וסטורי',
  },
  'ig-square': {
    id: 'ig-square',
    label: 'פוסט מרובע (1:1)',
    shortLabel: 'מרובע 1:1',
    width: 1080,
    height: 1080,
    ratio: 1,
    filenameTag: 'instagram-square-1x1',
    description: '1080×1080 · ריבוע קלאסי לפיד',
  },
  wide: {
    id: 'wide',
    label: 'מסך רחב (16:9)',
    shortLabel: 'רחב 16:9',
    width: 1920,
    height: 1080,
    ratio: 16 / 9,
    filenameTag: 'widescreen-16x9',
    description: '1920×1080 · מסך רחב קולנועי',
  },
};

export interface ActiveRecorderSession {
  format: ExportFormat;
  aspectPreset: VideoAspectPresetId;
  /** Called synchronously right after renderer.render(scene, camera) each frame. */
  captureFrame: (elapsedSec: number) => void;
  /** Gracefully finish encoding and deliver the Blob via onComplete. */
  stop: () => void;
  /** Cancel immediately on unmount without invoking onComplete. */
  abort: () => void;
}

export interface CreateRecorderOptions {
  canvas: HTMLCanvasElement;
  audioStream: MediaStream | null;
  format: ExportFormat;
  aspectPreset: VideoAspectPresetId;
  onComplete: (
    blobUrl: string,
    mimeType: string,
    format: ExportFormat,
    aspectPreset: VideoAspectPresetId
  ) => void;
  onError: (msg: string) => void;
}

/**
 * Draws the WebGL canvas onto the exact target export canvas using center-crop ("cover")
 * so there is never stretching even if CSS subpixel rounding causes a 1-2px aspect delta.
 */
function drawCanvasCover(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  dstW: number,
  dstH: number
) {
  const srcW = src.width || dstW;
  const srcH = src.height || dstH;
  const srcAspect = srcW / srcH;
  const dstAspect = dstW / dstH;

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;

  if (Math.abs(srcAspect - dstAspect) > 0.002) {
    if (srcAspect > dstAspect) {
      sw = srcH * dstAspect;
      sx = (srcW - sw) * 0.5;
    } else {
      sh = srcW / dstAspect;
      sy = (srcH - sh) * 0.5;
    }
  }

  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, dstW, dstH);
}

function pickSupportedMediaRecorderMime(
  format: ExportFormat,
  hasAudio: boolean
): string | null {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) {
    return null;
  }

  const candidates =
    format === 'mp4'
      ? hasAudio
        ? [
            'video/mp4;codecs=avc1.640028,mp4a.40.2',
            'video/mp4;codecs=avc1.4D4028,mp4a.40.2',
            'video/mp4;codecs=avc1.42E028,mp4a.40.2',
            'video/mp4;codecs=avc1,mp4a.40.2',
            'video/mp4',
          ]
        : [
            'video/mp4;codecs=avc1.640028',
            'video/mp4;codecs=avc1.4D4028',
            'video/mp4;codecs=avc1.42E028',
            'video/mp4;codecs=avc1',
            'video/mp4',
          ]
      : hasAudio
        ? [
            'video/webm;codecs=vp9,opus',
            'video/webm;codecs=vp8,opus',
            'video/webm;codecs=vp9',
            'video/webm',
          ]
        : [
            'video/webm;codecs=vp9',
            'video/webm;codecs=vp8',
            'video/webm',
          ];

  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Ignore unsupported mime check errors
    }
  }
  return null;
}

function createMediaRecorderSession(
  opts: CreateRecorderOptions,
  chosenMime: string
): ActiveRecorderSession {
  const { canvas, audioStream, format, aspectPreset, onComplete, onError } = opts;
  const preset = VIDEO_ASPECT_PRESETS[aspectPreset];
  const width = preset.width;
  const height = preset.height;

  // Offscreen exact-resolution staging canvas guarantees Instagram's exact 1080x1350 / 1080x1920 / 1080x1080 output
  const staging = document.createElement('canvas');
  staging.width = width;
  staging.height = height;
  const stagingCtx = staging.getContext('2d', { alpha: false });
  if (!stagingCtx) {
    throw new Error('Failed to create 2D staging context');
  }
  stagingCtx.imageSmoothingEnabled = true;
  stagingCtx.imageSmoothingQuality = 'high';
  drawCanvasCover(stagingCtx, canvas, width, height);

  const videoStream = staging.captureStream(30);
  const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
  if (audioStream) {
    tracks.push(...audioStream.getAudioTracks());
  }
  const combinedStream = new MediaStream(tracks);

  const recorder = chosenMime
    ? new MediaRecorder(combinedStream, {
        mimeType: chosenMime,
        videoBitsPerSecond: 7_500_000,
      })
    : new MediaRecorder(combinedStream);

  const recordedChunks: Blob[] = [];
  const finalMime =
    chosenMime || recorder.mimeType || (format === 'mp4' ? 'video/mp4' : 'video/webm');
  let aborted = false;
  let stopped = false;

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      recordedChunks.push(ev.data);
    }
  };

  recorder.onstop = () => {
    if (aborted) return;
    if (recordedChunks.length === 0) {
      onError('לא נלכדו פריימים בהקלטה. נסה שוב.');
      return;
    }
    const blob = new Blob(recordedChunks, { type: finalMime });
    const url = URL.createObjectURL(blob);
    onComplete(url, finalMime, format, aspectPreset);
  };

  recorder.onerror = () => {
    if (aborted) return;
    onError('אירעה שגיאה במהלך הקלטת הסרטון.');
  };

  recorder.start(250);

  return {
    format,
    aspectPreset,
    captureFrame() {
      if (aborted || stopped) return;
      drawCanvasCover(stagingCtx, canvas, width, height);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    },
    abort() {
      aborted = true;
      stopped = true;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore teardown errors
        }
      }
    },
  };
}

async function pickSupportedAvcConfig(
  targetW: number,
  targetH: number
): Promise<{ config: VideoEncoderConfig; width: number; height: number } | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  // Try full Instagram HD resolution first (H.264 Level 4.0/4.2), then graceful 720p-equivalent fallback for Level 3.1
  const resolutionTiers = [
    { width: targetW, height: targetH, bitrate: 7_500_000 },
    {
      width: Math.max(2, Math.floor((targetW * 0.67) / 2) * 2),
      height: Math.max(2, Math.floor((targetH * 0.67) / 2) * 2),
      bitrate: 4_500_000,
    },
  ];

  const codecs = [
    'avc1.640028', // High Profile L4.0 (supports 1080x1350, 1080x1920, 1920x1080)
    'avc1.4d002a', // Main Profile L4.2
    'avc1.420028', // Baseline Profile L4.0
    'avc1.42001f', // Baseline Profile L3.1
    'avc1.42E01E', // Constrained Baseline L3.0
  ];

  for (const tier of resolutionTiers) {
    for (const codec of codecs) {
      const config: VideoEncoderConfig = {
        codec,
        width: tier.width,
        height: tier.height,
        bitrate: tier.bitrate,
        framerate: 30,
        avc: { format: 'avc' },
      };
      try {
        const support = await VideoEncoder.isConfigSupported(config);
        if (support.supported && support.config) {
          return { config: support.config, width: tier.width, height: tier.height };
        }
      } catch {
        // Try next profile
      }
    }
  }
  return null;
}

async function createWebCodecsMp4Session(
  opts: CreateRecorderOptions
): Promise<ActiveRecorderSession | null> {
  const { canvas, aspectPreset, onComplete, onError } = opts;
  const preset = VIDEO_ASPECT_PRESETS[aspectPreset];
  const resolved = await pickSupportedAvcConfig(preset.width, preset.height);
  if (!resolved) return null;

  const { config, width, height } = resolved;

  const staging = document.createElement('canvas');
  staging.width = width;
  staging.height = height;
  const stagingCtx = staging.getContext('2d', { alpha: false });
  if (!stagingCtx) return null;
  stagingCtx.imageSmoothingEnabled = true;
  stagingCtx.imageSmoothingQuality = 'high';

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
      frameRate: 30,
    },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let aborted = false;
  let stopping = false;
  let frameIndex = 0;
  let lastCaptureSec = -1;
  let lastTimestampUs = -1;
  const minFrameIntervalSec = 1 / 30;

  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (aborted) return;
      muxer.addVideoChunk(chunk, meta);
    },
    error: () => {
      if (aborted) return;
      aborted = true;
      onError('אירעה שגיאה בקידוד קובץ ה-MP4.');
    },
  });

  encoder.configure(config);

  return {
    format: 'mp4',
    aspectPreset,
    captureFrame(elapsedSec: number) {
      if (aborted || stopping || encoder.state !== 'configured') return;
      if (lastCaptureSec >= 0 && elapsedSec - lastCaptureSec < minFrameIntervalSec * 0.85) {
        return;
      }
      if (encoder.encodeQueueSize > 8) return;

      lastCaptureSec = elapsedSec;
      drawCanvasCover(stagingCtx, canvas, width, height);

      const rawUs = Math.round(elapsedSec * 1_000_000);
      const timestampUs = lastTimestampUs < 0 ? rawUs : Math.max(lastTimestampUs + 10_000, rawUs);
      lastTimestampUs = timestampUs;

      const frame = new VideoFrame(staging, {
        timestamp: timestampUs,
        duration: Math.round(1_000_000 / 30),
      });
      try {
        const keyFrame = frameIndex % 60 === 0;
        encoder.encode(frame, { keyFrame });
        frameIndex += 1;
      } finally {
        frame.close();
      }
    },
    stop() {
      if (stopping || aborted) return;
      stopping = true;

      void (async () => {
        try {
          if (encoder.state === 'configured') {
            await encoder.flush();
          }
          if (encoder.state !== 'closed') {
            encoder.close();
          }
          if (aborted) return;

          if (frameIndex === 0) {
            onError('לא נלכדו פריימים לקובץ MP4. נסה להקליט למשך שנייה לפחות.');
            return;
          }

          muxer.finalize();
          const blob = new Blob([target.buffer], { type: 'video/mp4' });
          const url = URL.createObjectURL(blob);
          onComplete(url, 'video/mp4', 'mp4', aspectPreset);
        } catch {
          if (!aborted) {
            onError('אירעה שגיאה בסיום יצירת קובץ ה-MP4.');
          }
        }
      })();
    },
    abort() {
      aborted = true;
      stopping = true;
      try {
        if (encoder.state !== 'closed') {
          encoder.close();
        }
      } catch {
        // Ignore teardown errors
      }
    },
  };
}

export async function createVideoRecorderSession(
  opts: CreateRecorderOptions
): Promise<ActiveRecorderSession | null> {
  const { canvas, audioStream, format, onError } = opts;

  if (format === 'mp4') {
    // Tier 1: Native browser MediaRecorder MP4 (supports live audio + hardware H.264)
    const mp4Mime = pickSupportedMediaRecorderMime('mp4', Boolean(audioStream));
    if (mp4Mime && typeof HTMLCanvasElement.prototype.captureStream === 'function') {
      try {
        return createMediaRecorderSession(opts, mp4Mime);
      } catch {
        // Fall through to WebCodecs + mp4-muxer
      }
    }

    // Tier 2: WebCodecs H.264 + mp4-muxer (universal standards-compliant Instagram MP4 fallback)
    const webCodecsSession = await createWebCodecsMp4Session(opts);
    if (webCodecsSession) {
      return webCodecsSession;
    }

    onError('הדפדפן הנוכחי אינו תומך בייצוא MP4 ישיר. ניתן להשתמש בכפתור ייצוא WebM.');
    return null;
  }

  // WebM path
  if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
    onError('הדפדפן אינו תומך בהקלטת וידאו ישירה מהקנבס.');
    return null;
  }

  const webmMime = pickSupportedMediaRecorderMime('webm', Boolean(audioStream)) || '';
  try {
    return createMediaRecorderSession(opts, webmMime);
  } catch {
    onError('לא ניתן להתחיל הקלטת WebM בדפדפן זה.');
    return null;
  }
}
