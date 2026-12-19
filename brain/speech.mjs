// Splits a reply into sentences and turns each one into an MP3 with Edge TTS.
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const VOICE = process.env.OPENSTAR_VOICE ?? 'en-GB-RyanNeural';
/** Speaking speed relative to normal; Edge TTS default felt slow on the TV. */
const RATE = process.env.OPENSTAR_RATE ?? '+20%';

export function splitSentences(text) {
  const parts =
    text
      .replace(/\s+/g, ' ')
      .trim()
      .match(/[^.!?]+(?:[.!?]+["\x27)\]]*|$)/g) ?? [];
  return parts.map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

/**
 * Live replies use one subtitle style. The emph/alert emotion styles of the approved mockup
 * were dropped by the project owner (2026-12-19); the UI still supports them for the ?demo clip.
 */
export function styleOf() {
  return 'normal';
}

export async function synthesize(text) {
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const chunks = [];
    for await (const chunk of tts.toStream(text, { rate: RATE }).audioStream) chunks.push(chunk);
    return Buffer.concat(chunks);
  } finally {
    tts.close();
  }
}
