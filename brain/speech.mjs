// Splits a reply into sentences and turns each one into an MP3 with Edge TTS.
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const VOICE = process.env.OPENSTAR_VOICE ?? 'en-GB-RyanNeural';

export function splitSentences(text) {
  const parts =
    text
      .replace(/\s+/g, ' ')
      .trim()
      .match(/[^.!?]+(?:[.!?]+["\x27)\]]*|$)/g) ?? [];
  return parts.map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

/** Placeholder until the agent labels sentences: an exclamation mark reads as emphasis. */
export function styleOf(sentence) {
  return sentence.endsWith('!') ? 'emph' : 'normal';
}

export async function synthesize(text) {
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const chunks = [];
    for await (const chunk of tts.toStream(text).audioStream) chunks.push(chunk);
    return Buffer.concat(chunks);
  } finally {
    tts.close();
  }
}
