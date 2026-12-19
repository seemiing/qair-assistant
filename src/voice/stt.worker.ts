/// <reference lib="webworker" />
import { env, pipeline } from '@huggingface/transformers';
import { ASSET_BASE, STT_MODEL } from './config.ts';

env.allowLocalModels = false;
// Self-hosted ONNX Runtime files (same version as transformers.js uses).
const wasm = env.backends.onnx.wasm;
if (wasm) wasm.wasmPaths = `${ASSET_BASE}/ort-stt/`;

type Recognizer = (audio: Float32Array) => Promise<{ text: string } | { text: string }[]>;
let recognizer: Promise<Recognizer> | null = null;

async function hasWebGpu(): Promise<boolean> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return !!(await gpu?.requestAdapter());
  } catch {
    return false;
  }
}

function load(): Promise<Recognizer> {
  recognizer ??= (async () => {
    const create = (device: 'webgpu' | 'wasm') =>
      pipeline('automatic-speech-recognition', STT_MODEL, {
        device,
        dtype: device === 'webgpu' ? 'fp32' : 'q8',
        progress_callback: (p: unknown) => postMessage({ type: 'progress', p }),
      });
    let device: 'webgpu' | 'wasm' = (await hasWebGpu()) ? 'webgpu' : 'wasm';
    let asr;
    try {
      asr = await create(device);
    } catch (error) {
      if (device === 'wasm') throw error;
      device = 'wasm'; // WebGPU listed but not usable: fall back to the CPU build
      asr = await create(device);
    }
    postMessage({ type: 'ready', device });
    return asr as unknown as Recognizer;
  })();
  return recognizer;
}

self.onmessage = async (event: MessageEvent<{ id: number; audio?: Float32Array }>) => {
  const { id, audio } = event.data;
  try {
    const asr = await load();
    if (!audio) return; // warm-up only
    const started = performance.now();
    const out = await asr(audio);
    const text = (Array.isArray(out) ? out[0]?.text : out.text) ?? '';
    postMessage({
      type: 'result',
      id,
      text: text.trim(),
      ms: Math.round(performance.now() - started),
    });
  } catch (error) {
    postMessage({
      type: 'error',
      id,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
