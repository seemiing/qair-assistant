import { BAR_COUNT } from '../config.ts';
import { toBars } from '../audio/levels.ts';

export interface Mic {
  stream: MediaStream;
  /** Microphone loudness 0..1 and spectrum bars for the waveform. Never silent-then-normalised. */
  read(): { level: number; bars: number[] };
  stop(): void;
}

const DB_FLOOR = -62;
const DB_CEIL = -22;

/**
 * Opens the microphone with the browser's echo cancellation on (so the assistant's own voice
 * from the speakers is mostly removed, which is what makes barge-in possible).
 * Needs https or localhost.
 */
export async function openMic(context: AudioContext): Promise<Mic> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone needs https or localhost');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.5;
  analyser.minDecibels = -90;
  analyser.maxDecibels = -25;
  // Not connected to the speakers: that would play the microphone back.
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const spectrum = new Uint8Array(analyser.frequencyBinCount);
  const usable = Math.round(4000 / (context.sampleRate / analyser.fftSize));
  return {
    stream,
    read() {
      analyser.getFloatTimeDomainData(samples);
      analyser.getByteFrequencyData(spectrum);
      let sum = 0;
      for (const s of samples) sum += s * s;
      const db = 20 * Math.log10(Math.sqrt(sum / samples.length) + 1e-9);
      const level = Math.min(1, Math.max(0, (db - DB_FLOOR) / (DB_CEIL - DB_FLOOR)));
      return { level, bars: toBars(spectrum, BAR_COUNT, usable) };
    },
    stop() {
      source.disconnect();
      for (const track of stream.getTracks()) track.stop();
    },
  };
}
