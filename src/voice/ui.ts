import type { VoiceView } from './controller.ts';

/** Listening indicator under the waveform: a ring that follows the microphone level, and a hint. */
export function createListenIndicator(root: HTMLElement) {
  root.hidden = false;
  root.innerHTML = '<i class="ring"></i><span class="hint"></span>';
  const ring = root.querySelector<HTMLElement>('.ring')!;
  const hint = root.querySelector<HTMLElement>('.hint')!;
  let last = '';
  return {
    update(view: VoiceView, level: number, thinking: boolean, speaking: boolean) {
      ring.style.setProperty('--lvl', level.toFixed(3));
      const mode = !view.mic
        ? 'off'
        : thinking
          ? 'thinking'
          : speaking
            ? 'speaking'
            : view.hearing
              ? 'hearing'
              : view.transcribing
                ? 'transcribing'
                : view.awake
                  ? 'awake'
                  : 'asleep';
      if (mode === last) return;
      last = mode;
      root.dataset.mode = mode;
      const texts: Record<string, string> = {
        off: view.error ? `MIC UNAVAILABLE: ${view.error}`.toUpperCase() : 'MIC OFF',
        asleep: 'SAY \u201cWAKE UP MARVIN\u201d',
        awake: 'I\u2019M LISTENING',
        hearing: 'I\u2019M LISTENING',
        transcribing: 'GOT IT\u2026',
        thinking: '',
        speaking: 'SPEAK TO INTERRUPT',
      };
      hint.textContent = texts[mode] ?? '';
    },
  };
}

/** `?voice=debug`: a small event log in the corner. Also kept in window.__voiceLog for tests. */
export function createDebugLog(root: HTMLElement) {
  root.hidden = false;
  const lines: string[] = [];
  const start = performance.now();
  (window as unknown as { __voiceLog: string[] }).__voiceLog = lines;
  return (kind: string, detail = '') => {
    const line = `${((performance.now() - start) / 1000).toFixed(1).padStart(6)}s ${kind.padEnd(9)} ${detail}`;
    lines.push(line);
    root.textContent = lines.slice(-14).join('\n');
  };
}
