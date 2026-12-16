import { BAR_COUNT, FFT_SIZE, SMOOTHING } from '../config.ts';
import { Normalizer, rms, toBars } from './levels.ts';

const VOICE_MAX_HZ = 4000;

export function createAnalyser(context: AudioContext, input: AudioNode) {
  const analyser = context.createAnalyser();
  analyser.fftSize = FFT_SIZE;
  analyser.smoothingTimeConstant = SMOOTHING;
  input.connect(analyser);
  analyser.connect(context.destination);

  const samples = new Float32Array(analyser.fftSize);
  const spectrum = new Uint8Array(analyser.frequencyBinCount);
  const usable = Math.round(VOICE_MAX_HZ / (context.sampleRate / analyser.fftSize));
  const normalizer = new Normalizer();

  return {
    read() {
      analyser.getFloatTimeDomainData(samples);
      analyser.getByteFrequencyData(spectrum);
      return { level: normalizer.next(rms(samples)), bars: toBars(spectrum, BAR_COUNT, usable) };
    },
  };
}
