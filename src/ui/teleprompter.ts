interface Line {
  text: string;
  /** Sentence this line starts in, and how far into that sentence (0..1, by characters). */
  sentence: number;
  fraction: number;
}

interface Jump {
  at: number;
  line: number;
}

/** Rows kept visible above and below the line being read. */
const ROWS_ABOVE = 1;

/**
 * Teleprompter subtitles: the whole reply is laid out as lines in a fixed window. The line being
 * read sits in the middle; when its last word has been spoken the block jumps up by one line.
 * The voice does not report lines, so a jump is timed by characters within the sentence.
 */
export function createTeleprompter(root: HTMLElement) {
  const roll = document.createElement('div');
  roll.className = 'roll';
  root.append(roll);
  let pitch = 0;
  let lines: Line[] = [];
  let jumps: Jump[] = [];

  /** Break the sentences into the lines the browser would wrap them into. */
  function layout(sentences: string[]): Line[] {
    const probe = document.createElement('div');
    probe.className = 'probe';
    const words: { el: HTMLSpanElement; sentence: number; offset: number; length: number }[] = [];
    for (const [sentence, text] of sentences.entries()) {
      let offset = 0;
      for (const word of text.split(/\s+/).filter(Boolean)) {
        const el = document.createElement('span');
        el.textContent = word;
        probe.append(el, ' ');
        words.push({ el, sentence, offset, length: Math.max(1, text.length) });
        offset += word.length + 1;
      }
    }
    root.append(probe);
    const out: Line[] = [];
    let top = Number.NaN;
    for (const w of words) {
      const y = w.el.offsetTop;
      if (y !== top) {
        top = y;
        out.push({ text: '', sentence: w.sentence, fraction: w.offset / w.length });
      }
      const last = out[out.length - 1];
      if (last) last.text += (last.text ? ' ' : '') + w.el.textContent;
    }
    probe.remove();
    return out;
  }

  function show(line: number) {
    for (const [n, el] of [...roll.children].entries()) el.classList.toggle('cur', n === line);
    roll.style.transform = `translateY(${(ROWS_ABOVE - line) * pitch}px)`;
  }

  return {
    /** A sentence has started playing. The first one (`reply` given) lays out the whole reply. */
    onSentence(index: number, durationMs: number, now: number, reply?: string[]) {
      if (reply) {
        lines = layout(reply);
        jumps = [];
        roll.replaceChildren(
          ...lines.map((line) => {
            const el = document.createElement('div');
            el.className = 'normal';
            el.textContent = line.text;
            return el;
          }),
        );
        pitch = roll.firstElementChild?.getBoundingClientRect().height ?? 0;
        roll.style.transition = 'none';
        show(0);
        void roll.offsetWidth;
        roll.style.transition = '';
        root.classList.remove('off');
      }
      for (const [n, line] of lines.entries()) {
        if (n > 0 && line.sentence === index)
          jumps.push({ at: now + line.fraction * durationMs, line: n });
      }
      jumps.sort((a, b) => a.at - b.at);
    },
    /** Call every frame. */
    tick(now: number) {
      let target = -1;
      while (jumps[0] && jumps[0].at <= now) target = jumps.shift()!.line;
      if (target >= 0) show(target);
    },
    fadeOut() {
      root.classList.add('off');
    },
  };
}
