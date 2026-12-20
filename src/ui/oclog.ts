import './oclog.css';

const KEY = 'openstar.oclog';
const MAX_LINES = 8;

export interface LogEvent {
  t: number;
  kind: string;
  text: string;
}

/**
 * Debug panel: the OpenClaw log, one short line per event (question, RAG, agent, TTS), last
 * 8 lines. Key D (or the DEBUG tab) shows/hides it; the choice is remembered. Shown by default
 * (the Mac's own page is also served from the kiosk address); `?debug=0` hides it, for the TV.
 */
export function createOpenclawLog() {
  const saved = localStorage.getItem(KEY);
  const forced = new URLSearchParams(location.search).get('debug');
  let shown = forced === '0' ? false : saved === null ? true : saved === '1';
  const root = document.createElement('div');
  root.id = 'oclog';
  root.innerHTML =
    '<button type="button" class="tab">DEBUG \u00b7 D</button>' +
    '<div class="panel"><h3>OPENCLAW LOG <span>[D] hide</span></h3><pre></pre></div>';
  document.body.append(root);
  const pre = root.querySelector('pre')!;
  const lines: string[] = [];
  const apply = () => {
    root.dataset.shown = shown ? '1' : '0';
  };
  const toggle = () => {
    shown = !shown;
    localStorage.setItem(KEY, shown ? '1' : '0');
    apply();
  };
  root.querySelector('.tab')!.addEventListener('click', toggle);
  root.querySelector('h3')!.addEventListener('click', toggle);
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'd' || e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
    toggle();
  });
  apply();
  return (e: LogEvent) => {
    const d = new Date(e.t);
    const time = [d.getHours(), d.getMinutes(), d.getSeconds()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
    lines.push(`${time} ${e.kind.padEnd(7)} ${e.text}`);
    if (lines.length > MAX_LINES) lines.shift();
    pre.textContent = lines.join('\n');
  };
}
