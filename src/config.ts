export const MAX_SENTENCES = 3;
export const BAR_COUNT = 141;
export const FFT_SIZE = 2048;
export const SMOOTHING = 0.4;
/** Drawing is capped to keep the old TV graphics card and CPU comfortable. */
export const MAX_FPS = 30;
/** Pause before the demo clip plays again. */
export const REPLAY_DELAY_MS = 6000;
/**
 * The local brain process (OpenClaw lite + Edge TTS). The kiosk page (loopback :8791) talks to it
 * directly. Any other page (dev server, browser on the LAN) uses its own origin, where the page
 * server forwards /events and /audio to the brain.
 */
export const BRAIN_URL =
  ['127.0.0.1', 'localhost'].includes(location.hostname) && location.port === '8791'
    ? 'http://127.0.0.1:8792'
    : '';
/** Silence between two spoken sentences. */
export const SENTENCE_GAP_S = 0.4;
/** Edge TTS pads every clip with silence; trim anything quieter than this at both ends. */
export const TRIM_LEVEL = 0.012;
/** Silence kept at each end of a trimmed clip. */
export const TRIM_KEEP_S = 0.04;
/** Live mode: the subtitles stay this long after the voice has finished, then fade out. */
export const SUBTITLE_HOLD_MS = 1500;
