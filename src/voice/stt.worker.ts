/// <reference lib="webworker" />
import { env, pipeline } from '@huggingface/transformers';
import { ASSET_BASE, STT_MODELS, type SttChoice } from './config.ts';

env.allowLocalModels = false;
// Self-hosted ONNX Runtime files (same version as transformers.js uses).
const wasm = env.backends.onnx.wasm;
if (wasm) wasm.wasmPaths = `${ASSET_BASE}/ort-stt/`;

type Recognizer = (
  audio: Float32Array,
  options?: Record<string, unknown>,
) => Promise<{ text: string } | { text: string }[]>;
let english = false;
let override: SttChoice | null = null;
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
    const create = (device: 'webgpu' | 'wasm') => {
      // Big model only on the GPU; the CPU build keeps the tiny one.
      const choice = device === 'webgpu' && override === 'turbo' ? 'turbo' : 'tiny';
      const model = STT_MODELS[choice];
      english = model.english;
      const dtype = device === 'wasm' ? 'q8' : choice === 'turbo' ? 'q4f16' : 'fp32';
      return pipeline('automatic-speech-recognition', model.id, {
        device,
        dtype,
        progress_callback: (p: unknown) => postMessage({ type: 'progress', p }),
      });
    };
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

self.onmessage = async (
  event: MessageEvent<{ id: number; audio?: Float32Array; choice?: SttChoice | null }>,
) => {
  const { id, audio, choice } = event.data;
  if (choice) override = choice;
  try {
    const asr = await load();
    if (!audio) return; // warm-up only
    const started = performance.now();
    const out = await asr(audio, english ? { language: 'english', task: 'transcribe' } : {});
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
