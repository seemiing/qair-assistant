import { expect, test } from 'vitest';
import { Normalizer, rms, toBars } from '../src/audio/levels.ts';
import { ACCENT, mix } from '../src/render/theme.ts';

test('rms of silence and of a sine wave', () => {
  expect(rms(new Float32Array(100))).toBe(0);
  const sine = Float32Array.from({ length: 1000 }, (_, i) => Math.sin((2 * Math.PI * i) / 100));
  expect(rms(sine)).toBeCloseTo(Math.SQRT1_2, 3);
});

test('normalizer keeps silence low and lifts quiet speech', () => {
  const n = new Normalizer();
  expect(n.next(0)).toBe(0);
  expect(n.next(0.05)).toBe(1);
  expect(n.next(0.025)).toBeGreaterThan(0.4);
});

test('bars stay within 0..1 and use only the voice range', () => {
  const spectrum = new Uint8Array(1024);
  spectrum.fill(255, 0, 200);
  const bars = toBars(spectrum, 141, 200);
  expect(bars).toHaveLength(141);
  expect(bars.every((b) => b === 1)).toBe(true);
});

test('colour mix', () => {
  expect(mix(ACCENT.normal, ACCENT.alert, 0)).toEqual(ACCENT.normal);
  expect(mix(ACCENT.normal, ACCENT.alert, 1)).toEqual(ACCENT.alert);
});
