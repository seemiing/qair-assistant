import type { SentenceCue } from '../types.ts';

/** Emits each cue once, when the audio clock passes its start time. */
export class Scheduler {
  private next = 0;
  private readonly cues: readonly SentenceCue[];
  private readonly onCue: (cue: SentenceCue) => void;

  constructor(cues: readonly SentenceCue[], onCue: (cue: SentenceCue) => void) {
    this.cues = [...cues].sort((a, b) => a.startMs - b.startMs);
    this.onCue = onCue;
  }

  reset(): void {
    this.next = 0;
  }

  tick(timeMs: number): void {
    let cue = this.cues[this.next];
    while (cue && cue.startMs <= timeMs) {
      this.next++;
      this.onCue(cue);
      cue = this.cues[this.next];
    }
  }
}
