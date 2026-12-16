import { MAX_SENTENCES } from '../config.ts';
import type { SentenceCue } from '../types.ts';

export function createSubtitles(root: HTMLElement, max = MAX_SENTENCES) {
  return {
    add(cue: SentenceCue) {
      const span = document.createElement('span');
      span.className = `sentence ${cue.style}`;
      span.textContent = cue.text;
      root.append(span, ' ');
      while (root.children.length > max) {
        root.firstElementChild?.remove();
      }
      // Force a style pass so the fade-in transition runs.
      void span.offsetWidth;
      span.classList.add('on');
    },
    fadeOut() {
      for (const child of root.children) child.classList.remove('on');
    },
    clear() {
      root.replaceChildren();
    },
  };
}
