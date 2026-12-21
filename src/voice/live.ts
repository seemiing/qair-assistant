import { isNoise, matchWake, words } from './wake.ts';

/** Collects the 16 kHz frames of the utterance being spoken, so it can be transcribed while it goes on. */
export class FrameBuffer {
  private pre: Float32Array[] = [];
  private cur: Float32Array[] | null = null;
  /** Frames kept from before the speech start (the VAD starts a little late). */
  private readonly padFrames: number;
  constructor(padFrames = 10) {
    this.padFrames = padFrames;
  }

  push(frame: Float32Array): void {
    const copy = frame.slice();
    if (this.cur) this.cur.push(copy);
    else {
      this.pre.push(copy);
      if (this.pre.length > this.padFrames) this.pre.shift();
    }
  }

  start(): void {
    this.cur = [...this.pre];
    this.pre = [];
  }

  end(): void {
    this.cur = null;
  }

  get active(): boolean {
    return this.cur !== null;
  }

  /** Samples so far, capped to the last `maxSeconds` (Whisper takes 30 s at most). */
  snapshot(maxSeconds = 28): Float32Array {
    const frames = this.cur ?? [];
    const size = frames.reduce((n, f) => n + f.length, 0);
    const out = new Float32Array(size);
    let at = 0;
    for (const f of frames) {
      out.set(f, at);
      at += f.length;
    }
    const max = maxSeconds * 16000;
    return out.length > max ? out.slice(out.length - max) : out;
  }
}

/**
 * What to show on screen for a partial transcript. While awake everything said is shown; while
 * asleep only what follows the wake phrase (other chatter stays private and off screen).
 * Returns '' for nothing to show.
 */
export function liveText(raw: string, awake: boolean): string {
  if (isNoise(raw)) return '';
  const wake = matchWake(raw);
  if (wake) return wake.rest ? tidy(raw, wake.rest) : '';
  return awake ? tidy(raw, '') : '';
}

/** Keep Whisper's own spelling and punctuation: cut the wake phrase off the front of the raw text. */
function tidy(raw: string, rest: string): string {
  const text = raw
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!rest) return text;
  const n = words(rest).length;
  const tokens = text.split(' ');
  return tokens.slice(Math.max(0, tokens.length - n)).join(' ');
}
