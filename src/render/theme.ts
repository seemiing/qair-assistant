import type { Style } from '../types.ts';

export type Rgb = [number, number, number];

/** Waveform accent per subtitle style (mockup/MOCKUPS.md). */
export const ACCENT: Record<Style, Rgb> = {
  normal: [40, 170, 255],
  emph: [130, 235, 255],
  alert: [255, 176, 60],
};

/** Waveform colour while the brain is thinking. */
export const THINKING_COLOR: Rgb = [60, 220, 130];

export function mix(from: Rgb, to: Rgb, t: number): Rgb {
  return [0, 1, 2].map((i) => from[i]! + (to[i]! - from[i]!) * t) as Rgb;
}
