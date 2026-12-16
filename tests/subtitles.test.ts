// @vitest-environment jsdom
import { expect, test } from 'vitest';
import type { SentenceCue } from '../src/types.ts';
import { createSubtitles } from '../src/ui/subtitles.ts';

const cue = (text: string, style: SentenceCue['style'] = 'normal'): SentenceCue => ({
  id: text,
  text,
  style,
  startMs: 0,
  durationMs: 1,
});

test('keeps the three newest sentences with their own style', () => {
  const root = document.createElement('div');
  const subtitles = createSubtitles(root);
  subtitles.add(cue('one'));
  subtitles.add(cue('two', 'alert'));
  subtitles.add(cue('three', 'emph'));
  subtitles.add(cue('four'));
  expect([...root.children].map((c) => c.textContent)).toEqual(['two', 'three', 'four']);
  expect(root.children[0]?.classList.contains('alert')).toBe(true);
});
