import { BRAIN_URL, SENTENCE_GAP_S, TRIM_KEEP_S, TRIM_LEVEL } from '../config.ts';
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
  /** Called with each OpenClaw log line the brain sends (event "log"). */
  onLog: ((entry: { t: number; kind: string; text: string }) => void) | null = null;
  private readonly replies = new Map<string, ReplyEvent['sentences']>();
  private readonly playing = new Set<AudioBufferSourceNode>();
  /** Replies cut off by stop(): their sentences may still arrive, and are dropped. */
  private readonly stopped = new Set<string>();

  constructor(context: AudioContext) {
    this.context = context;
    this.output = context.createGain();
  }

  getAudioNode(): AudioNode {
    return this.output;
  }

  connect(): void {
    // Cloudflare quick tunnels (https pages) do not pass server-sent events: long-poll instead.
    if (location.protocol === 'https:' && !BRAIN_URL) {
      this.poll();
      return;
    }
    const source = new EventSource(`${BRAIN_URL}/events`);
    source.addEventListener('reply', (event) => this.onReply((event as MessageEvent<string>).data));
    source.addEventListener('sentence', (event) =>
      this.onSentence((event as MessageEvent<string>).data),
    );
    source.addEventListener('log', (event) => this.onLogRaw((event as MessageEvent<string>).data));
    this.source = source;
  }

  private onLogRaw(raw: string): void {
    try {
      this.onLog?.(JSON.parse(raw));
    } catch {
      // ignore a malformed log line
    }
  }

  private closed = false;

  private async poll(): Promise<void> {
    let after: number | null = null;
    while (!this.closed) {
      try {
        const response = await fetch(`/poll${after === null ? '' : `?after=${after}`}`);
        if (!response.ok) throw new Error(`poll ${response.status}`);
        const body = (await response.json()) as {
          last: number;
          events: { id: number; event: string; data: string }[];
        };
        for (const e of body.events) {
          if (e.event === 'reply') this.onReply(e.data);
          else if (e.event === 'sentence') this.onSentence(e.data);
          else if (e.event === 'log') this.onLogRaw(e.data);
        }
        after = body.events.at(-1)?.id ?? body.last;
      } catch {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }

  private onReply(raw: string): void {
    const data = JSON.parse(raw) as ReplyEvent;
    this.replies.set(data.replyId, data.sentences);
    // Keep only the latest few replies.
    for (const id of [...this.replies.keys()].slice(0, -5)) this.replies.delete(id);
  }

  private onSentence(raw: string): void {
    const data = JSON.parse(raw) as SentenceEvent;
    // Decode in order so sentences never swap places.
    this.chain = this.chain.then(() => this.enqueue(data)).catch(console.error);
  }

  /** Barge-in: stop the voice now and drop the rest of the replies that are known so far. */
  stop(): void {
    for (const id of this.replies.keys()) this.stopped.add(id);
    for (const node of this.playing) {
      node.onended = null;
      try {
        node.stop();
      } catch {
        // already finished
      }
    }
    this.playing.clear();
    this.pending = [];
    this.busyUntil = 0;
  }

  close(): void {
    this.closed = true;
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
    if (this.stopped.has(event.replyId)) return;
    const response = await fetch(`${BRAIN_URL}${event.audio}`);
    if (!response.ok) throw new Error(`audio ${event.audio}: HTTP ${response.status}`);
    const buffer = await this.context.decodeAudioData(await response.arrayBuffer());
    if (this.stopped.has(event.replyId)) return;
    const node = this.context.createBufferSource();
    node.buffer = buffer;
    node.connect(this.output);
    this.playing.add(node);
    node.onended = () => this.playing.delete(node);
    const now = this.context.currentTime;
    const gap = this.busyUntil > now ? SENTENCE_GAP_S : 0;
    const at = Math.max(now + 0.05, this.busyUntil + gap);
    const [from, to] = trimmed(buffer);
    node.start(at, from, to - from);
    this.busyUntil = at + (to - from);
    this.pending.push({
      at,
      cue: {
        id: `${event.replyId}-${event.index}`,
        text: event.text,
        style: event.style,
        startMs: at * 1000,
        durationMs: (to - from) * 1000,
        index: event.index,
        reply: event.index === 0 ? this.replies.get(event.replyId)?.map((x) => x.text) : undefined,
      },
    });
  }
}

/** [start, end] in seconds with the silence at both ends cut off (never empty). */
function trimmed(buffer: AudioBuffer): [number, number] {
  const data = buffer.getChannelData(0);
  let first = 0;
  while (first < data.length && Math.abs(data[first] ?? 0) < TRIM_LEVEL) first++;
  let last = data.length - 1;
  while (last > first && Math.abs(data[last] ?? 0) < TRIM_LEVEL) last--;
  if (first >= last) return [0, buffer.duration];
  const rate = buffer.sampleRate;
  const from = Math.max(0, first / rate - TRIM_KEEP_S);
  const to = Math.min(buffer.duration, last / rate + TRIM_KEEP_S);
  return [from, to];
}
