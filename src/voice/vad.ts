import { MicVAD } from '@ricky0123/vad-web';
import { ASSET_BASE, VAD_NEGATIVE, VAD_POSITIVE, VAD_REDEMPTION_MS } from './config.ts';

export interface VadEvents {
  /** Speech has been going on for a few frames (not a click). */
  onSpeechStart(): void;
  /** Possible speech began (may turn out to be a click). */
  onRawSpeechStart?(): void;
  /** The possible speech was too short to count. */
  onMisfire?(): void;
  /** Speech ended. `audio` is mono 16 kHz, -1..1. */
  onSpeechEnd(audio: Float32Array): void;
  /** Frame probability 0..1, for the debug panel. */
  onProbability?(p: number): void;
  /** Every 16 kHz audio frame, whether speech or not. */
  onFrame?(frame: Float32Array): void;
}

/** Silero VAD on the given microphone stream. Runs in an AudioWorklet + onnxruntime-web (wasm). */
export async function startVad(
  context: AudioContext,
  stream: MediaStream,
  events: VadEvents,
): Promise<MicVAD> {
  const vad = await MicVAD.new({
    model: 'v6',
    redemptionMs: VAD_REDEMPTION_MS,
    positiveSpeechThreshold: VAD_POSITIVE,
    negativeSpeechThreshold: VAD_NEGATIVE,
    audioContext: context,
    getStream: async () => stream,
    // The stream belongs to the caller: never stop its tracks.
    pauseStream: async () => {},
    resumeStream: async () => stream,
    baseAssetPath: `${ASSET_BASE}/`,
    onnxWASMBasePath: `${ASSET_BASE}/ort-vad/`,
    onSpeechStart: () => events.onRawSpeechStart?.(),
    onVADMisfire: () => events.onMisfire?.(),
    onSpeechRealStart: () => events.onSpeechStart(),
    onSpeechEnd: (audio) => events.onSpeechEnd(audio),
    onFrameProcessed: (p, frame) => {
      events.onFrame?.(frame);
      events.onProbability?.(p.isSpeech);
    },
  });
  await vad.start();
  return vad;
}
