import '@fontsource/inter/300.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import './styles/main.css';
import { createAnalyser } from './audio/analyser.ts';
import { FileSource } from './audio/file-source.ts';
import { LiveVoice } from './audio/live-voice.ts';
import { BAR_COUNT, BRAIN_URL, MAX_FPS, REPLAY_DELAY_MS } from './config.ts';
import { ACCENT, mix, type Rgb } from './render/theme.ts';
import { createWaveform } from './render/waveform.ts';
import demoScript from './script/demo-script.json';
import { Scheduler } from './script/scheduler.ts';
import type { SentenceCue, Style, UiState } from './types.ts';
import { createChat } from './ui/chat.ts';
import { startClock } from './ui/header.ts';
import { createSubtitles } from './ui/subtitles.ts';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function start() {
  startClock(element('clock'));
  const subtitles = createSubtitles(element('subtitles'));
  const waveform = createWaveform(element<HTMLCanvasElement>('wave'));
  const notice = element('notice');

  const context = new AudioContext();
  if (!new URLSearchParams(location.search).has('demo'))
    return startLive(context, subtitles, waveform);
  const source = await FileSource.load(context, '/audio/demo-voice.wav');
  const analyser = createAnalyser(context, source.getAudioNode());

  let state: UiState = 'LISTENING';
  let style: Style = 'normal';
  let color: Rgb = ACCENT.normal;
  let level = 0.1;

  const setState = (next: UiState) => {
    state = next;
    element('status').textContent = next;
  };
  const scheduler = new Scheduler(demoScript as SentenceCue[], (cue) => {
    style = cue.style;
    subtitles.add(cue);
  });

  const play = async () => {
    subtitles.clear();
    scheduler.reset();
    await source.play();
    setState('SPEAKING');
  };
  source.onEnded(() => {
    setState('LISTENING');
    style = 'normal';
    subtitles.fadeOut();
    setTimeout(() => void play(), REPLAY_DELAY_MS);
  });

  let drawnAt = 0;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    // A few ms of slack, so a 60 Hz screen draws every second frame.
    if (now - drawnAt < 1000 / MAX_FPS - 4) return;
    drawnAt = now;
    const audio = analyser.read();
    const speaking = state === 'SPEAKING';
    if (speaking) scheduler.tick(source.currentTime() * 1000);
    const idle = 0.1 + 0.03 * Math.sin(now / 900);
    level += ((speaking ? Math.max(idle, audio.level) : idle) - level) * 0.44;
    color = mix(color, ACCENT[style], 0.12);
    const bars = speaking
      ? audio.bars
      : Array.from({ length: BAR_COUNT }, (_, i) => 0.4 + 0.3 * Math.sin(i * 1.7 + now / 600));
    waveform.draw(bars, level, color);
  };
  requestAnimationFrame(frame);

  // The kiosk allows autoplay; a normal browser needs one click first.
  // resume() does not settle while autoplay is blocked, so give up after a moment.
  await Promise.race([context.resume(), new Promise((done) => setTimeout(done, 300))]);
  if (context.state === 'running') return play();
  notice.textContent = 'Click to start audio';
  notice.hidden = false;
  document.body.style.cursor = 'pointer';
  addEventListener(
    'pointerdown',
    () => {
      notice.hidden = true;
      document.body.style.cursor = '';
      void play();
    },
    { once: true },
  );
}

/** Live mode: the brain pushes sentences, we speak and show them. `?demo` keeps the M1 clip. */
async function startLive(
  context: AudioContext,
  subtitles: ReturnType<typeof createSubtitles>,
  waveform: ReturnType<typeof createWaveform>,
) {
  const voice = new LiveVoice(context);
  const analyser = createAnalyser(context, voice.getAudioNode());
  let state: UiState = 'LISTENING';
  let style: Style = 'normal';
  let color: Rgb = ACCENT.normal;
  let level = 0.1;
  let lastSpoke = 0;
  let previewed = '';
  let thinking = false;
  // The kiosk (talks to the brain directly) has no typing box; other pages do.
  if (!BRAIN_URL)
    createChat(
      element('chat'),
      (busy) => (thinking = busy),
      () => {
        if (context.state !== 'running') {
          void context.resume();
          element('notice').hidden = true;
        }
      },
    );
  voice.onPreview = (cue) => {
    if (state === 'LISTENING') subtitles.clear();
    previewed = cue.id;
    style = cue.style;
    subtitles.add({ id: cue.id, text: cue.text, style: cue.style, startMs: 0, durationMs: 0 });
    lastSpoke = performance.now();
  };

  let drawnAt = 0;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    if (now - drawnAt < 1000 / MAX_FPS - 4) return;
    drawnAt = now;
    for (const cue of voice.due()) {
      style = cue.style;
      // The first sentence is already on screen from the preview.
      if (cue.id === previewed) continue;
      if (state === 'LISTENING') subtitles.clear();
      subtitles.add(cue);
    }
    const speaking = voice.speaking();
    if (speaking) lastSpoke = now;
    const next: UiState = speaking ? 'SPEAKING' : thinking ? 'THINKING' : 'LISTENING';
    if (next !== state) {
      state = next;
      element('status').textContent = next;
    }
    if (!speaking && lastSpoke && now - lastSpoke > REPLAY_DELAY_MS) {
      lastSpoke = 0;
      style = 'normal';
      subtitles.fadeOut();
    }
    const audio = analyser.read();
    const idle = 0.1 + 0.03 * Math.sin(now / 900);
    level += ((speaking ? Math.max(idle, audio.level) : idle) - level) * 0.44;
    color = mix(color, ACCENT[style], 0.12);
    const bars = speaking
      ? audio.bars
      : Array.from({ length: BAR_COUNT }, (_, i) => 0.4 + 0.3 * Math.sin(i * 1.7 + now / 600));
    waveform.draw(bars, level, color);
  };
  requestAnimationFrame(frame);
  voice.connect();

  await Promise.race([context.resume(), new Promise((done) => setTimeout(done, 300))]);
  if (context.state === 'running') return;
  const notice = element('notice');
  notice.textContent = 'Click to enable sound';
  notice.hidden = false;
  addEventListener(
    'pointerdown',
    () => {
      notice.hidden = true;
      void context.resume();
    },
    { once: true },
  );
}

start().catch((error: unknown) => {
  console.error(error);
  const notice = element('notice');
  notice.textContent = `Openstar error: ${error instanceof Error ? error.message : String(error)}`;
  notice.hidden = false;
});
