import { expect, test } from 'vitest';
import { formatClock, ordinal } from '../src/ui/header.ts';

test('ordinal suffixes', () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal)).toEqual(
    '1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 31st'.split(' '),
  );
});

test('clock format', () => {
  expect(formatClock(new Date(2026, 11, 16, 15, 9))).toBe('Dec 16th 2026 15:09');
});
