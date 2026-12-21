import { STT_CHOICE } from './config.ts';

/** Speech-to-text interface: today Whisper in a Web Worker, later maybe the server or a cloud API. */
export interface Stt {
  /** Starts loading the model (first call downloads it, later calls use the browser cache). */
  warmUp(): void;
  transcribe(audio: Float32Array): Promise<{ text: string; ms: number }>;
  readonly status: 'idle' | 'loading' | 'ready';
  onStatus?: (status: string, detail?: string) => void;
}

export function createWhisperStt(): Stt {
  const worker = new Worker(new URL('./stt.worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<
    number,
    { ok: (v: { text: string; ms: number }) => void; fail: (e: Error) => void }
  >();
  let nextId = 1;
  const lastProgress = new Map<string, number>();
  const stt: Stt = {
    status: 'idle',
    warmUp() {
      if (this.status !== 'idle') return;
      (this as { status: Stt['status'] }).status = 'loading';
      this.onStatus?.('loading');
      worker.postMessage({ id: 0, choice: STT_CHOICE });
    },
    transcribe(audio) {
      this.warmUp();
      const id = nextId++;
      return new Promise((ok, fail) => {
        waiting.set(id, { ok, fail });
        worker.postMessage({ id, audio }, [audio.buffer]);
      });
    },
  };
  worker.onmessage = (event: MessageEvent<Record<string, unknown>>) => {
    const m = event.data;
    if (m.type === 'ready') {
      (stt as { status: Stt['status'] }).status = 'ready';
      stt.onStatus?.('ready', String(m.device));
    } else if (m.type === 'progress') {
      const p = m.p as { status?: string; progress?: number; file?: string };
      const pct = Math.floor((p.progress ?? 0) / 25) * 25;
      if (p.status === 'progress' && lastProgress.get(p.file ?? '') !== pct) {
        lastProgress.set(p.file ?? '', pct);
        stt.onStatus?.('loading', `${p.file ?? ''} ${pct}%`);
      }
    } else if (m.type === 'result') {
      waiting.get(m.id as number)?.ok({ text: String(m.text), ms: Number(m.ms) });
      waiting.delete(m.id as number);
    } else if (m.type === 'error') {
      const w = waiting.get(m.id as number);
      if (w) w.fail(new Error(String(m.message)));
      else stt.onStatus?.('error', String(m.message));
      waiting.delete(m.id as number);
    }
  };
  return stt;
}
