import { BAR_COUNT } from '../config.ts';
import type { Rgb } from './theme.ts';

/** Vertical band of the screen the waveform and its reflection use. */
const BAND_TOP = 0.2;
const BAND_HEIGHT = 0.72;
/** The glow is drawn this much smaller and stretched by the compositor, which also softens it. */
const GLOW_SCALE = 0.25;
/** [line width, alpha, blur] in screen pixels: haze, mid glow. */
const GLOW = [
  [14, 0.16, 34],
  [7, 0.3, 16],
] as const;

const envelope = (t: number) => Math.exp(-(((t - 0.5) / 0.26) ** 2));

function context2d(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  return ctx;
}

function resize(canvas: HTMLCanvasElement, width: number, height: number) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}

export function createWaveform(canvas: HTMLCanvasElement) {
  const glow = document.createElement('canvas');
  glow.id = 'glow';
  canvas.before(glow);
  const ctx = context2d(canvas);
  const haze = context2d(glow);
  for (const element of [canvas, glow]) {
    element.style.top = `${BAND_TOP * 100}%`;
    element.style.height = `${BAND_HEIGHT * 100}%`;
  }

  return {
    draw(bars: readonly number[], level: number, color: Rgb) {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(window.innerWidth * dpr);
      const h = Math.round(window.innerHeight * dpr);
      const top = Math.round(h * BAND_TOP);
      const band = Math.round(h * BAND_HEIGHT);
      resize(canvas, w, band);
      resize(glow, Math.round(w * GLOW_SCALE), Math.round(band * GLOW_SCALE));

      const cy = h * 0.46;
      const span = w * 0.62;
      const x0 = (w - span) / 2;
      const scale = w / 1920;
      const rgb = color.map(Math.round).join(',');
      // One path for all bars, so every layer is a single stroke.
      const path = new Path2D();
      for (let i = 0; i < BAR_COUNT; i++) {
        const t = i / (BAR_COUNT - 1);
        const a = envelope(t) * (0.3 + 0.7 * (bars[i] ?? 0)) * h * 0.2 * level + 2 * dpr;
        path.moveTo(x0 + span * t, cy - a);
        path.lineTo(x0 + span * t, cy + a);
      }

      haze.setTransform(1, 0, 0, 1, 0, 0);
      haze.clearRect(0, 0, glow.width, glow.height);
      haze.setTransform(GLOW_SCALE, 0, 0, GLOW_SCALE, 0, -top * GLOW_SCALE);
      haze.lineCap = 'round';
      haze.shadowColor = `rgb(${rgb})`;
      for (const [width, alpha, blur] of GLOW) {
        // shadowBlur ignores the transform, so it is scaled by hand.
        haze.shadowBlur = blur * dpr * GLOW_SCALE;
        haze.strokeStyle = `rgba(${rgb},${alpha})`;
        haze.lineWidth = width * scale;
        haze.stroke(path);
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, band);
      ctx.setTransform(1, 0, 0, 1, 0, -top);
      ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(${rgb},0.95)`;
      ctx.lineWidth = 2.5 * scale;
      ctx.stroke(path);

      ctx.fillStyle = `rgba(${rgb},0.18)`;
      ctx.fillRect(x0, cy, span, Math.max(1, scale));

      ctx.save();
      ctx.globalAlpha = 0.07;
      ctx.translate(0, cy * 2 + h * 0.02);
      ctx.scale(1, -0.18);
      ctx.strokeStyle = `rgb(${rgb})`;
      ctx.lineWidth = 3 * scale;
      ctx.stroke(path);
      ctx.restore();
    },
  };
}
