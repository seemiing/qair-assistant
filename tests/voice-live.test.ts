import { expect, test } from 'vitest';
import { FrameBuffer, liveText } from '../src/voice/live.ts';

test('partial text is shown while awake, trimmed of noise', () => {
  expect(liveText('What is Soil Net', true)).toBe('What is Soil Net');
  expect(liveText('[BLANK_AUDIO]', true)).toBe('');
  expect(liveText('you', true)).toBe('');
});

test('while asleep only text after the wake phrase is shown', () => {
  expect(liveText('What is Soil Net', false)).toBe('');
  expect(liveText('Wake up Marvin.', false)).toBe('');
  expect(liveText("Wake up, Marvin, what's the weather", false)).toBe("what's the weather");
  expect(liveText("Wake up, Marvin, what's the weather", true)).toBe("what's the weather");
});

test('frame buffer keeps a little audio from before the speech start and caps the length', () => {
  const b = new FrameBuffer(2);
  for (let i = 0; i < 5; i++) b.push(new Float32Array(512).fill(i));
  expect(b.active).toBe(false);
  b.start();
  b.push(new Float32Array(512).fill(9));
  const snap = b.snapshot();
  expect(snap.length).toBe(512 * 3);
  expect(snap[0]).toBe(3);
  expect(snap[snap.length - 1]).toBe(9);
  b.end();
  expect(b.active).toBe(false);
  b.start();
  for (let i = 0; i < 2000; i++) b.push(new Float32Array(512));
  expect(b.snapshot(1).length).toBe(16000);
});
