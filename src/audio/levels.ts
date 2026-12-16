/** RMS of time-domain samples in -1..1. */
export function rms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / samples.length);
}

const FLOOR = 0.02;

/** Scales a level against the recent peak so quiet and loud voices both read well. */
export class Normalizer {
  private peak = FLOOR;

  next(value: number): number {
    this.peak = Math.max(value, this.peak * 0.995, FLOOR);
    return value < FLOOR / 4 ? 0 : Math.min(1, value / this.peak);
  }
}

/** Spreads the voice range of the spectrum over the bars, neighbours kept apart. */
export function toBars(spectrum: Uint8Array, count: number, usable: number): number[] {
  const limit = Math.max(1, Math.min(usable, spectrum.length));
  return Array.from({ length: count }, (_, i) => (spectrum[(i * 37) % limit] ?? 0) / 255);
}
