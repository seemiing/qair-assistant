/** Where the voice code finds its files (copied by scripts/copy-voice-assets.mjs). */
export const ASSET_BASE = '/voice-assets';
/** The wake phrase. Matching is fuzzy, see wake.ts. */
export const WAKE_PHRASE = 'wake up marvin';
/** After the wake phrase, how long the assistant waits for the question to start. */
export const ARMED_MS = 8000;
/** After an answer is spoken, follow-up questions need no wake phrase for this long. */
export const FOLLOW_UP_MS = 12000;
/** Whisper model. tiny.en is the smallest, fast enough on CPU; base.en is more accurate. */
export const STT_MODEL = 'onnx-community/whisper-tiny.en';
/** Extra time (ms) speech must go on after the VAD's own 400 ms check before it interrupts the assistant. */
export const BARGE_IN_MIN_MS = 100;
/** Silence (ms) that ends an utterance. The VAD default of 1400 made every answer 0.6 s slower. */
export const VAD_REDEMPTION_MS = 800;
/** Speech shorter than this is not worth transcribing. */
export const MIN_UTTERANCE_MS = 400;
