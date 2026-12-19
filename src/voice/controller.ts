import {
  ARMED_MS,
  BARGE_HOLD_MS,
  BARGE_LEVEL,
  BARGE_LOUD_RATIO,
  FOLLOW_UP_MS,
  MIN_UTTERANCE_MS,
} from './config.ts';
import { openMic, type Mic } from './mic.ts';
import type { Stt } from './stt.ts';
import { startVad } from './vad.ts';
import { isNoise, matchWake } from './wake.ts';

/** The parts of the page the controller talks to. */
export interface VoiceHost {
  context: AudioContext;
  /** True while the assistant's voice is playing or queued. */
  speaking(): boolean;
  /** Cuts the assistant's voice off (barge-in). */
  stopSpeaking(): void;
  /** Sends the question to the brain; resolves when the brain has answered (voice follows). */
  ask(text: string): Promise<void>;
  /** The wake phrase alone was heard: the brain answers with a quick plain-LLM greeting. */
  wake?(): Promise<void>;
}

export interface VoiceView {
  mic: boolean;
  /** A wake phrase has been heard and the next utterance is a question. */
  awake: boolean;
  /** Someone is speaking right now (VAD). */
  hearing: boolean;
  transcribing: boolean;
  /** Short note for the hint line / debug panel. */
  error: string;
}

export type LogFn = (kind: string, detail?: string) => void;

/**
 * Wake word + VAD + STT + barge-in, as one small state machine.
 *   asleep --"wake up marvin"--> awake --utterance--> question sent --reply spoken--> awake (follow-up window)
 * Speaking over the assistant for a moment cuts its voice off and counts as a question.
 */
export class VoiceController {
  private mic: Mic | null = null;
  private awakeUntil = 0;
  private hearing = false;
  private bargeTimer = 0;
  private wasSpeaking = false;
  private busy = 0;
  private asking = 0;
  private queue: Promise<void> = Promise.resolve();
  private error = '';
  bargeIn = true;

  private readonly host: VoiceHost;
  private readonly stt: Stt;
  private readonly log: LogFn;

  constructor(host: VoiceHost, stt: Stt, log: LogFn = () => {}) {
    this.host = host;
    this.stt = stt;
    this.log = log;
  }

  async start(): Promise<void> {
    try {
      this.stt.warmUp();
      this.mic = await openMic(this.host.context);
      this.log('mic', 'open');
      await startVad(this.host.context, this.mic.stream, {
        onSpeechStart: () => this.speechStart(),
        onSpeechEnd: (audio) => this.speechEnd(audio),
      });
      this.log('vad', 'running');
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      this.log('error', this.error);
      this.mic?.stop();
      this.mic = null;
    }
  }

  /** Mic level and bars for the waveform, or null when there is no microphone. */
  read(): { level: number; bars: number[] } | null {
    return this.mic?.read() ?? null;
  }

  /** Call every frame with performance.now(). */
  tick(now: number): VoiceView {
    const speaking = this.host.speaking();
    if (this.asking > 0) this.awakeUntil = now + 60000;
    else if (this.wasSpeaking && !speaking && this.awake(now)) this.awakeUntil = now + FOLLOW_UP_MS;
    if (speaking !== this.wasSpeaking) this.log('assistant', speaking ? 'speaking' : 'quiet');
    this.wasSpeaking = speaking;
    return {
      mic: !!this.mic,
      awake: this.awake(now),
      hearing: this.hearing,
      transcribing: this.busy > 0,
      error: this.error,
    };
  }

  private awake(now = performance.now()): boolean {
    return now < this.awakeUntil;
  }

  private speechStart(): void {
    this.hearing = true;
    this.log('speech', 'start');
    if (this.bargeIn && this.host.speaking()) {
      // Only real, loud speech may cut the assistant off: sample the mic level for a moment.
      clearInterval(this.bargeTimer);
      let loud = 0;
      let total = 0;
      const startedAt = performance.now();
      this.bargeTimer = window.setInterval(() => {
        if (!this.hearing || !this.host.speaking()) return clearInterval(this.bargeTimer);
        total++;
        if ((this.mic?.read().level ?? 0) >= BARGE_LEVEL) loud++;
        if (performance.now() - startedAt < BARGE_HOLD_MS) return;
        clearInterval(this.bargeTimer);
        if (loud / total >= BARGE_LOUD_RATIO) {
          this.host.stopSpeaking();
          this.awakeUntil = performance.now() + ARMED_MS;
          this.log('barge-in', 'assistant stopped');
        } else {
          this.log('barge-in', `too quiet (${loud}/${total} loud), ignored`);
        }
      }, 40);
    }
  }

  private speechEnd(audio: Float32Array): void {
    this.hearing = false;
    clearInterval(this.bargeTimer);
    const ms = (audio.length / 16000) * 1000;
    this.log('speech', `end ${Math.round(ms)} ms`);
    if (ms < MIN_UTTERANCE_MS) return;
    // The assistant is talking and this was not loud enough to interrupt it: most likely its own
    // voice coming back through the microphone.
    if (this.host.speaking()) return this.log('ignored', 'while assistant speaks');
    this.queue = this.queue
      .then(() => this.handle(audio))
      .catch((e) => this.log('error', String(e)));
  }

  private async handle(audio: Float32Array): Promise<void> {
    this.busy++;
    let text: string;
    try {
      const result = await this.stt.transcribe(audio);
      text = result.text;
      this.log('stt', `${result.ms} ms: "${text}"`);
    } finally {
      this.busy--;
    }
    if (isNoise(text)) return;
    const now = performance.now();
    const wake = matchWake(text);
    let question: string;
    if (this.awake(now)) {
      question = wake ? wake.rest : text;
    } else if (wake) {
      if (!wake.rest) {
        this.awakeUntil = now + ARMED_MS;
        this.log('wake', 'awake, waiting for the question');
        void this.host.wake?.().catch((e) => this.log('error', `wake reply failed: ${String(e)}`));
        return;
      }
      question = wake.rest;
      this.log('wake', 'with question');
    } else {
      return this.log('ignored', 'no wake phrase');
    }
    if (!question) return;
    this.log('ask', question);
    this.asking++;
    this.awakeUntil = now + 60000;
    try {
      await this.host.ask(question);
    } catch (e) {
      this.log('error', `ask failed: ${String(e)}`);
    } finally {
      this.asking--;
    }
  }
}
