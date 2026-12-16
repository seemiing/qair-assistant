// Counts animation frames of the kiosk page for 60 s through the local debug port.
import { writeFileSync } from 'node:fs';

const pages = await (await fetch('http://127.0.0.1:9222/json')).json();
const page = pages.find((p) => p.type === 'page' && p.url.includes(':8791'));
if (!page) throw new Error('kiosk page not found');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, fail) => {
  ws.onopen = ok;
  ws.onerror = fail;
});
const expression = `new Promise((done) => {
  const gaps = []; let last; const start = performance.now();
  requestAnimationFrame(function f(t) {
    if (last !== undefined) gaps.push(t - last);
    last = t;
    if (t - start < 60000) return requestAnimationFrame(f);
    gaps.sort((a, b) => a - b);
    const total = gaps.reduce((a, b) => a + b, 0);
    done({ fps: +(1000 * gaps.length / total).toFixed(1),
      p95ms: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1),
      over50ms: gaps.filter((g) => g > 50).length, frames: gaps.length,
      size: innerWidth + 'x' + innerHeight });
  });
})`;
ws.send(
  JSON.stringify({
    id: 1,
    method: 'Runtime.evaluate',
    params: { expression, awaitPromise: true, returnByValue: true },
  }),
);
const reply = await new Promise((ok) => {
  ws.onmessage = (e) => ok(JSON.parse(e.data));
});
console.log(reply.result?.result?.value ?? reply);
// Screenshot of the page as Chrome renders it, taken after the timing so it does not skew it.
ws.send(JSON.stringify({ id: 2, method: 'Page.captureScreenshot', params: { format: 'png' } }));
const shot = await new Promise((ok) => {
  ws.onmessage = (e) => ok(JSON.parse(e.data));
});
writeFileSync('/tmp/openstar-kiosk.png', Buffer.from(shot.result.data, 'base64'), { mode: 0o644 });
console.log('screenshot: /tmp/openstar-kiosk.png');
ws.close();
