// One-off generator for the fixed M1 demo clip (not part of the app's runtime TTS path).
// Sends the sentences in demo-script.json to Microsoft Edge TTS, then writes the clip
// and the measured start/duration of every sentence back into the script.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MPEGDecoder } from 'mpg123-decoder';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const VOICE = process.env.OPENSTAR_VOICE ?? 'en-GB-RyanNeural';
const LEAD_MS = 400;
const GAP_MS = 450;
const TAIL_MS = 600;
const SILENCE = 0.004;

const root = new URL('..', import.meta.url);
const scriptUrl = new URL('src/script/demo-script.json', root);
const cues = JSON.parse(readFileSync(scriptUrl, 'utf8'));

const tts = new MsEdgeTTS();
await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
const decoder = new MPEGDecoder();
await decoder.ready;

async function speak(text) {
  const chunks = [];
  for await (const chunk of tts.toStream(text).audioStream) chunks.push(chunk);
  await decoder.reset();
  const { channelData, samplesDecoded, sampleRate } = decoder.decode(Buffer.concat(chunks));
  const pcm = channelData[0].subarray(0, samplesDecoded);
  // Trim the padding silence so cue times match the speech.
  const from = pcm.findIndex((s) => Math.abs(s) > SILENCE);
  const to = pcm.findLastIndex((s) => Math.abs(s) > SILENCE);
  if (from < 0) throw new Error(`No sound returned for: ${text}`);
  return { pcm: pcm.slice(from, to + 1), rate: sampleRate };
}

const clips = [];
for (const cue of cues) clips.push(await speak(cue.text));
tts.close();
decoder.free();

const rate = clips[0].rate;
const count = (ms) => Math.round((ms / 1000) * rate);
const length =
  count(LEAD_MS + TAIL_MS + GAP_MS * (clips.length - 1)) +
  clips.reduce((sum, c) => sum + c.pcm.length, 0);
const samples = new Int16Array(length);
let at = count(LEAD_MS);
clips.forEach(({ pcm }, i) => {
  cues[i].startMs = Math.round((at / rate) * 1000);
  cues[i].durationMs = Math.round((pcm.length / rate) * 1000);
  pcm.forEach((s, n) => (samples[at + n] = Math.max(-1, Math.min(1, s)) * 32767));
  at += pcm.length + count(GAP_MS);
});

const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + samples.byteLength, 4);
header.write('WAVEfmt ', 8);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);
header.writeUInt16LE(1, 22);
header.writeUInt32LE(rate, 24);
header.writeUInt32LE(rate * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(samples.byteLength, 40);

mkdirSync(new URL('public/audio/', root), { recursive: true });
writeFileSync(
  new URL('public/audio/demo-voice.wav', root),
  Buffer.concat([header, Buffer.from(samples.buffer)]),
);
writeFileSync(scriptUrl, `${JSON.stringify(cues, null, 2)}\n`);
console.log(cues.map((c) => `${c.id} ${c.startMs}+${c.durationMs}`).join('\n'));
