/** Fuzzy match of the wake phrase against a transcript (Whisper writes "Wake up, Marvin." etc.). */

export interface WakeMatch {
  /** What was said after the wake phrase ("" when only the phrase was said). */
  rest: string;
}

const TARGET = 'wakeupmarvin';
const NAME = 'marvin';
const HALLUCINATIONS = /^(thank you|thanks for watching|you|bye|\.+|uh|um|hmm+|mm+)$/;

export function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ') // [BLANK_AUDIO], (music)
    .replace(/[^a-z0-9' ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      row[j] = Math.min(above + 1, row[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length]!;
}

/** True when the transcript is empty, a bracketed note, or a typical Whisper hallucination. */
export function isNoise(text: string): boolean {
  const w = words(text);
  if (w.length === 0) return true;
  return w.length <= 2 && HALLUCINATIONS.test(w.join(' '));
}

/** Looks for the wake phrase (2 to 4 words glued together, tolerating 2 wrong letters). */
export function matchWake(transcript: string): WakeMatch | null {
  const w = words(transcript);
  for (let start = 0; start < w.length; start++) {
    for (let len = 2; len <= 4 && start + len <= w.length; len++) {
      const window = w.slice(start, start + len);
      const glued = window.join('');
      const last = window[window.length - 1]!;
      if (editDistance(glued, TARGET) <= 2 && editDistance(last, NAME) <= 2) {
        return { rest: w.slice(start + len).join(' ') };
      }
    }
  }
  return null;
}
