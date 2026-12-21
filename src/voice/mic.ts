import { BAR_COUNT } from '../config.ts';
import { toBars } from '../audio/levels.ts';
import { MIC_BROWSER_DSP, MIC_GAIN, MIC_HIGHPASS_HZ } from './config.ts';

export interface Mic {
  /** The cleaned-up signal (high-pass + gain): feed this to the VAD. */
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
      echoCancellation: MIC_BROWSER_DSP,
      noiseSuppression: MIC_BROWSER_DSP,
      // Automatic gain would lift every quiet noise, which is what makes it too sensitive.
      autoGainControl: false,
      channelCount: 1,
    },
  });
  const source = context.createMediaStreamSource(stream);
  const highpass = context.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = MIC_HIGHPASS_HZ;
  const gain = context.createGain();
  gain.gain.value = MIC_GAIN;
  const processed = context.createMediaStreamDestination();
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.5;
  analyser.minDecibels = -90;
  analyser.maxDecibels = -25;
  // Neither the analyser nor the destination is connected to the speakers (no playback of the mic).
  source.connect(highpass).connect(gain);
  gain.connect(analyser);
  gain.connect(processed);
  const samples = new Float32Array(analyser.fftSize);
  const spectrum = new Uint8Array(analyser.frequencyBinCount);
  const usable = Math.round(4000 / (context.sampleRate / analyser.fftSize));
  return {
    stream: processed.stream,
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
      gain.disconnect();
      for (const track of stream.getTracks()) track.stop();
    },
  };
}
