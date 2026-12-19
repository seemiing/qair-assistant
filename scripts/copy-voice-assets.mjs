// Copies the files the in-browser voice code needs (VAD model + worklet, ONNX Runtime wasm) into
// public/voice-assets so the page loads them from its own origin, not from a CDN.
// Generated files: gitignored, rebuilt by predev/prebuild.
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'voice-assets');
const nm = join(root, 'node_modules');
mkdirSync(out, { recursive: true });

const vad = join(nm, '@ricky0123', 'vad-web', 'dist');
for (const f of ['vad.worklet.bundle.min.js', 'silero_vad_v6.onnx'])
  cpSync(join(vad, f), join(out, f));

/** Plain (non-GPU) ONNX Runtime wasm files of one onnxruntime-web install. */
function copyOrt(dist, to, pattern) {
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(dist)) {
    if (pattern.test(f)) cpSync(join(dist, f), join(to, f));
  }
}
copyOrt(
  join(nm, 'onnxruntime-web', 'dist'),
  join(out, 'ort-vad'),
  /^ort-wasm-simd-threaded\.(mjs|wasm)$/,
);
const hf = join(nm, '@huggingface', 'transformers', 'node_modules', 'onnxruntime-web', 'dist');
copyOrt(
  existsSync(hf) ? hf : join(nm, 'onnxruntime-web', 'dist'),
  join(out, 'ort-stt'),
  /^ort-wasm-simd-threaded(\.asyncify)?\.(mjs|wasm)$/,
);
console.log('voice assets copied to public/voice-assets');
