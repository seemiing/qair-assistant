import { expect, test } from 'vitest';
import demo from '../src/script/demo-script.json';
import { Scheduler } from '../src/script/scheduler.ts';
import type { SentenceCue } from '../src/types.ts';

const cues = demo as SentenceCue[];

test('emits each cue once in order and again after reset', () => {
  const seen: string[] = [];
  const scheduler = new Scheduler(cues, (c) => seen.push(c.id));
  scheduler.tick(cues[0]!.startMs - 1);
  expect(seen).toEqual([]);
  scheduler.tick(cues[1]!.startMs);
  scheduler.tick(cues[1]!.startMs);
  expect(seen).toEqual(['s1', 's2']);
  scheduler.reset();
  scheduler.tick(cues[0]!.startMs);
  expect(seen).toEqual(['s1', 's2', 's1']);
});

test('demo script has all styles and no overlap', () => {
  expect(new Set(cues.map((c) => c.style))).toEqual(new Set(['normal', 'emph', 'alert']));
  cues.slice(1).forEach((c, i) => {
    expect(c.startMs).toBeGreaterThanOrEqual(cues[i]!.startMs + cues[i]!.durationMs);
  });
});
