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
/** Tuning knobs can be overridden in the page URL for quick tests, e.g. ?voice&gain=0.5&barge=0.7. */
function knob(name: string, fallback: number): number {
  const raw = new URLSearchParams(globalThis.location?.search ?? '').get(name);
  const value = raw === null ? NaN : Number(raw);
  return Number.isFinite(value) ? value : fallback;
}
/** Microphone gain before VAD and the level meter (1 = unchanged). Lower = less sensitive. */
export const MIC_GAIN = knob('gain', 0.7);
/** Rumble, fans and desk bumps below this frequency (Hz) are cut. */
export const MIC_HIGHPASS_HZ = 120;
/** Silero speech probability needed to start / keep a speech segment (library default 0.3 / 0.25). */
export const VAD_POSITIVE = knob('vadpos', 0.6);
export const VAD_NEGATIVE = knob('vadneg', 0.4);
/**
 * Barge-in gate: to cut the assistant off, the mic level (0..1, see mic.ts) must stay above
 * BARGE_LEVEL for BARGE_HOLD_MS, in at least BARGE_LOUD_RATIO of the samples. Noise and the
 * assistant's own voice coming back are quieter than someone actually talking over it.
 */
export const BARGE_LEVEL = knob('barge', 0.6);
export const BARGE_HOLD_MS = 300;
export const BARGE_LOUD_RATIO = 0.6;
/** Silence (ms) that ends an utterance. The VAD default of 1400 made every answer 0.6 s slower. */
export const VAD_REDEMPTION_MS = 800;
/** Speech shorter than this is not worth transcribing. */
export const MIN_UTTERANCE_MS = 400;
