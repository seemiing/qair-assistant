import { BAR_COUNT } from '../config.ts';
import type { Rgb } from './theme.ts';

/** [line width, alpha, blur]: wide haze, mid glow, bright core. */
const LAYERS = [
  [14, 0.1, 40],
  [7, 0.18, 20],
  [2.5, 0.95, 8],
] as const;

const envelope = (t: number) => Math.exp(-(((t - 0.5) / 0.26) ** 2));

export function createWaveform(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');

  return {
    draw(bars: readonly number[], level: number, color: Rgb) {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(canvas.clientWidth * dpr);
      const h = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.clearRect(0, 0, w, h);

      const cy = h * 0.46;
      const span = w * 0.62;
      const x0 = (w - span) / 2;
      const scale = w / 1920;
      const rgb = color.map(Math.round).join(',');
      const heights = Array.from({ length: BAR_COUNT }, (_, i) => {
        const t = i / (BAR_COUNT - 1);
        return envelope(t) * (0.3 + 0.7 * (bars[i] ?? 0)) * h * 0.2 * level + 2 * dpr;
      });
      // One path per layer, so each glow is blurred once per frame instead of once per bar.
      const path = new Path2D();
      heights.forEach((a, i) => {
        const x = x0 + (span * i) / (BAR_COUNT - 1);
        path.moveTo(x, cy - a);
        path.lineTo(x, cy + a);
      });

      ctx.lineCap = 'round';
      for (const [width, alpha, blur] of LAYERS) {
        ctx.save();
        ctx.shadowColor = `rgb(${rgb})`;
        ctx.shadowBlur = blur * dpr;
        ctx.strokeStyle = `rgba(${rgb},${alpha})`;
        ctx.lineWidth = width * scale;
        ctx.stroke(path);
        ctx.restore();
      }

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
