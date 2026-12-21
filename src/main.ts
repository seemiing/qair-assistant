import '@fontsource/inter/300.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import './styles/main.css';
import { createAnalyser } from './audio/analyser.ts';
import { FileSource } from './audio/file-source.ts';
import { LiveVoice } from './audio/live-voice.ts';
import { BAR_COUNT, BRAIN_URL, MAX_FPS, REPLAY_DELAY_MS, SUBTITLE_HOLD_MS } from './config.ts';
import { ACCENT, THINKING_COLOR, mix, type Rgb } from './render/theme.ts';
import { createWaveform } from './render/waveform.ts';
import demoScript from './script/demo-script.json';
import { Scheduler } from './script/scheduler.ts';
import type { SentenceCue, Style, UiState } from './types.ts';
import { createChat } from './ui/chat.ts';
import { createOpenclawLog } from './ui/oclog.ts';
import { startClock } from './ui/header.ts';
import { createSubtitles } from './ui/subtitles.ts';
import { createTeleprompter } from './ui/teleprompter.ts';
import { VoiceController, type VoiceView } from './voice/controller.ts';
import { createWhisperStt } from './voice/stt.ts';
import { createDebugLog, createListenIndicator } from './voice/ui.ts';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function start() {
  startClock(element('clock'));
  const subtitles = createSubtitles(element('subtitles'));
  const waveform = createWaveform(element<HTMLCanvasElement>('wave'));
  const notice = element('notice');

  const context = new AudioContext();
  if (!new URLSearchParams(location.search).has('demo')) return startLive(context, waveform);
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
async function startLive(context: AudioContext, waveform: ReturnType<typeof createWaveform>) {
  const voice = new LiveVoice(context);
  const analyser = createAnalyser(context, voice.getAudioNode());
  let state: UiState = 'LISTENING';
  let style: Style = 'normal';
  let color: Rgb = ACCENT.normal;
  let level = 0.1;
  let lastSpoke = 0;
  const prompter = createTeleprompter(element('prompter'));
  let thinking = false;

  // Voice input (wake word, VAD, STT, barge-in) is on by default. ?voice=off turns it off,
  // ?voice=debug adds an event log.
  const params = new URLSearchParams(location.search);
  const voiceParam = params.get('voice');
  let controller: VoiceController | null = null;
  let listen: ReturnType<typeof createListenIndicator> | null = null;
  let view: VoiceView | null = null;
  let micLevel = 0;
  if (voiceParam !== 'off' && voiceParam !== '0') {
    listen = createListenIndicator(element('listen'));
    const log = voiceParam === 'debug' ? createDebugLog(element('voice-log')) : undefined;
    const stt = createWhisperStt();
    stt.onStatus = (status, detail) => log?.('stt', `${status} ${detail ?? ''}`);
    controller = new VoiceController(
      {
        context,
        speaking: () => voice.speaking(),
        stopSpeaking: () => voice.stop(),
        live: (kind, text) => {
          if (kind === 'clear') prompter.clearLive();
          else if (kind === 'notice') prompter.notice(text);
          else prompter.showLive(text, kind === 'final');
        },
        wake: async () => {
          await fetch(`${BRAIN_URL}/wake`, { method: 'POST' });
        },
        ask: async (message) => {
          thinking = true;
          try {
            const response = await fetch(`${BRAIN_URL}/chat`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ message }),
            });
            if (!response.ok) throw new Error(`brain answered ${response.status}`);
          } finally {
            thinking = false;
          }
        },
      },
      stt,
      log,
    );
    if (params.get('bargein') === '0') controller.bargeIn = false;
    void controller.start();
  }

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

  let drawnAt = 0;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    if (now - drawnAt < 1000 / MAX_FPS - 4) return;
    drawnAt = now;
    for (const cue of voice.due()) {
      style = cue.style;
      prompter.onSentence(cue.index ?? 0, cue.durationMs, now, cue.reply);
    }
    const speaking = voice.speaking();
    if (speaking) lastSpoke = now;
    const next: UiState = speaking ? 'SPEAKING' : thinking ? 'THINKING' : 'LISTENING';
    if (next !== state) {
      state = next;
      element('status').textContent = next;
      document.body.classList.toggle('thinking', next === 'THINKING');
    }
    if (!speaking && lastSpoke && now - lastSpoke > SUBTITLE_HOLD_MS) {
      lastSpoke = 0;
      style = 'normal';
      if (!prompter.live) prompter.fadeOut();
    }
    prompter.tick(now);
    const audio = analyser.read();
    const thinkingNow = state === 'THINKING';
    const idle = thinkingNow ? 0.17 + 0.05 * Math.sin(now / 450) : 0.1 + 0.03 * Math.sin(now / 900);
    // While nobody is speaking, the waveform follows the microphone, even before VAD triggers.
    view = controller?.tick(now) ?? null;
    const mic = !speaking && !thinkingNow && view?.mic ? controller?.read() : null;
    micLevel += ((mic?.level ?? 0) - micLevel) * 0.5;
    const target = speaking
      ? Math.max(idle, audio.level)
      : mic
        ? Math.max(idle, 0.1 + 0.9 * micLevel)
        : idle;
    level += (target - level) * 0.44;
    const accent = !speaking && view?.hearing ? ACCENT.emph : ACCENT[style];
    color = mix(color, thinkingNow ? THINKING_COLOR : accent, 0.055);
    const bars = speaking
      ? audio.bars
      : (mic?.bars ??
        Array.from({ length: BAR_COUNT }, (_, i) => 0.4 + 0.3 * Math.sin(i * 1.7 + now / 600)));
    waveform.draw(bars, level, color);
    if (view) listen?.update(view, micLevel, thinkingNow, speaking);
  };
  requestAnimationFrame(frame);
  voice.onLog = createOpenclawLog();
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
