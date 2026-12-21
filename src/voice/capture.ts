/** Test aid (?capture=tag): saves what Whisper heard, as a wav, plus its transcript, on this Mac. */
function wav16k(audio: Float32Array): Uint8Array {
  const out = new DataView(new ArrayBuffer(44 + audio.length * 2));
  const text = (at: number, s: string) =>
    [...s].forEach((ch, i) => out.setUint8(at + i, ch.charCodeAt(0)));
  text(0, 'RIFF');
  out.setUint32(4, 36 + audio.length * 2, true);
  text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, 16000, true);
  out.setUint32(28, 32000, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  text(36, 'data');
  out.setUint32(40, audio.length * 2, true);
  audio.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return new Uint8Array(out.buffer);
}

export async function saveCapture(tag: string, audio: Float32Array, text: string, ms: number) {
  const query = new URLSearchParams({ tag, text, ms: String(ms) });
  try {
    await fetch(`/capture?${query}`, {
      method: 'POST',
      body: new Blob([wav16k(audio) as BlobPart]),
    });
  } catch {
    /* capture is optional */
  }
}
