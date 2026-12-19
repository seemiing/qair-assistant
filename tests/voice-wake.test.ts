import { expect, test } from 'vitest';
import { editDistance, isNoise, matchWake } from '../src/voice/wake.ts';

test('edit distance', () => {
  expect(editDistance('marvin', 'marvin')).toBe(0);
  expect(editDistance('marvyn', 'marvin')).toBe(1);
  expect(editDistance('', 'abc')).toBe(3);
});

test('wake phrase is found in common Whisper spellings', () => {
  for (const said of [
    'Wake up Marvin.',
    'Wake up, Marvin!',
    'wake-up marvin',
    'Wakeup Marvin',
    'Wake up Marvyn',
    'wait up marvin',
  ])
    expect(matchWake(said), said).toEqual({ rest: '' });
});

test('the question after the wake phrase is returned', () => {
  expect(matchWake("Wake up Marvin, what's the weather?")).toEqual({ rest: "what's the weather" });
  expect(matchWake('Hey. Wake up, Marvin. Turn on the lights')).toEqual({
    rest: 'turn on the lights',
  });
});

test('other speech does not wake it', () => {
  for (const said of [
    'Marvin',
    'wake up',
    'What time is it',
    'I was up at six',
    'The robot Marvin is sad',
    '',
  ])
    expect(matchWake(said), said).toBeNull();
});

test('silence hallucinations are noise', () => {
  for (const t of ['', '[BLANK_AUDIO]', 'Thank you.', 'you', '(silence)', '...'])
    expect(isNoise(t), t).toBe(true);
  expect(isNoise('Turn it up')).toBe(false);
});
