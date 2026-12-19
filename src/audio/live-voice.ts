import { BRAIN_URL, SENTENCE_GAP_S } from '../config.ts';
import type { SentenceCue, Style } from '../types.ts';

interface SentenceEvent {
  replyId: string;
  index: number;
  last: boolean;
  text: string;
  style: Style;
  audio: string;
}

interface ReplyEvent {
  replyId: string;
  sentences: { text: string; style: Style }[];
}

interface Pending {
  at: number; // AudioContext time when the sentence starts
  cue: SentenceCue;
}

/**
 * Plays sentences pushed by the brain, back to back, and tells the UI when each starts.
 * The AudioContext clock is the only clock, so subtitles stay in step with the sound.
 */
export class LiveVoice {
  private readonly context: AudioContext;
  private readonly output: GainNode;
  private pending: Pending[] = [];
  private busyUntil = 0;
  private chain: Promise<void> = Promise.resolve();
  private source: EventSource | null = null;
  /** Called when a reply has arrived, before any of its audio: shows the first sentence early. */
  onPreview: ((cue: { id: string; text: string; style: Style }) => void) | null = null;

  constructor(context: AudioContext) {
    this.context = context;
    this.output = context.createGain();
  }

  getAudioNode(): AudioNode {
    return this.output;
  }

  connect(): void {
    const source = new EventSource(`${BRAIN_URL}/events`);
    source.addEventListener('reply', (event) => {
      const data = JSON.parse((event as MessageEvent<string>).data) as ReplyEvent;
      const first = data.sentences[0];
      if (first)
        this.onPreview?.({ id: `${data.replyId}-0`, text: first.text, style: first.style });
    });
    source.addEventListener('sentence', (event) => {
      const data = JSON.parse((event as MessageEvent<string>).data) as SentenceEvent;
      // Decode in order so sentences never swap places.
      this.chain = this.chain.then(() => this.enqueue(data)).catch(console.error);
    });
    this.source = source;
  }

  close(): void {
    this.source?.close();
  }

  /** True while a sentence is playing or waiting to play. */
  speaking(): boolean {
    return this.context.currentTime < this.busyUntil || this.pending.length > 0;
  }

  /** Call every frame: returns the cues whose start time has passed. */
  due(): SentenceCue[] {
    const now = this.context.currentTime;
    const ready: SentenceCue[] = [];
    while (this.pending[0] && this.pending[0].at <= now) ready.push(this.pending.shift()!.cue);
    return ready;
  }

  private async enqueue(event: SentenceEvent): Promise<void> {
    const response = await fetch(`${BRAIN_URL}${event.audio}`);
    if (!response.ok) throw new Error(`audio ${event.audio}: HTTP ${response.status}`);
    const buffer = await this.context.decodeAudioData(await response.arrayBuffer());
    const node = this.context.createBufferSource();
    node.buffer = buffer;
    node.connect(this.output);
    const now = this.context.currentTime;
    const gap = this.busyUntil > now ? SENTENCE_GAP_S : 0;
    const at = Math.max(now + 0.05, this.busyUntil + gap);
    node.start(at);
    this.busyUntil = at + buffer.duration;
    this.pending.push({
      at,
      cue: {
        id: `${event.replyId}-${event.index}`,
        text: event.text,
        style: event.style,
        startMs: at * 1000,
        durationMs: buffer.duration * 1000,
      },
    });
  }
}
