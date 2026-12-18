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
export const SENTENCE_GAP_S = 0.15;
