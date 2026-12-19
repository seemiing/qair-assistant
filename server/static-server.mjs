import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @type {Record<string, string>} */
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.json': 'application/json',
};

/** Brain paths always reachable through the page server (read-only). /chat is opt-in, see `chat`. */
const PROXIED = /^\/(events|audio\/[\w-]+\.mp3)$/;

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {number} port brain port on 127.0.0.1
 */
function proxyToBrain(req, res, port) {
  const upstream = httpRequest({ host: '127.0.0.1', port, path: req.url, method: 'GET' }, (up) => {
    res.writeHead(up.statusCode ?? 502, up.headers);
    up.pipe(res);
  });
  upstream.on('error', () => void (res.headersSent || res.writeHead(502).end('brain unavailable')));
  res.on('close', () => upstream.destroy());
  upstream.end();
}

/**
 * Forwards a typed question to the brain. Only the `message` field is passed on (never `silent`
 * or anything else), and the brain always answers as a guest, so internal documents stay private.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {number} port brain port on 127.0.0.1
 */
async function proxyChat(req, res, port) {
  const reply = (/** @type {number} */ code, /** @type {unknown} */ body) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  // A page on another site must not be able to make the browser post here.
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host)
    return reply(403, { error: 'forbidden' });
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 4000) return reply(413, { error: 'too large' });
  }
  let message;
  try {
    message = String(JSON.parse(raw).message ?? '').trim();
  } catch {
    return reply(400, { error: 'bad json' });
  }
  if (!message) return reply(400, { error: 'empty message' });
  const payload = JSON.stringify({ message });
  const upstream = httpRequest(
    {
      host: '127.0.0.1',
      port,
      path: '/chat',
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) },
    },
    (up) => {
      res.writeHead(up.statusCode ?? 502, { 'content-type': 'application/json' });
      up.pipe(res);
    },
  );
  upstream.on('error', () => reply(502, { error: 'brain unavailable' }));
  upstream.end(payload);
}

/**
 * @param {string} dir folder to serve
 * @param {{ brainPort?: number, chat?: boolean }} [options] brain port: forward /events and /audio
 *   to it; chat: also forward POST /chat (LAN page only, never the kiosk)
 */
export function createStaticServer(dir, options = {}) {
  const root = resolve(dir);
  return createServer(async (req, res) => {
    try {
      const only = (req.url ?? '/').split('?')[0] ?? '/';
      if (options.brainPort && req.method === 'GET' && PROXIED.test(only))
        return proxyToBrain(req, res, options.brainPort);
      if (options.brainPort && options.chat && req.method === 'POST' && only === '/chat')
        return await proxyChat(req, res, options.brainPort);
      const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
      if (path === '/healthz') return void res.writeHead(200).end('ok');
      const file = join(root, path === '/' ? 'index.html' : path);
      if (!file.startsWith(root + sep) || !(await stat(file)).isFile()) throw new Error('no file');
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      createReadStream(file).pipe(res);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.OPENSTAR_PORT ?? 8790);
  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  // Loopback unless OPENSTAR_HOST names ONE interface address (e.g. the home LAN IP).
  // Never all interfaces: the UI must not be reachable from the Internet.
  const host = process.env.OPENSTAR_HOST ?? '127.0.0.1';
  if (host === '0.0.0.0' || host === '::') throw new Error('OPENSTAR_HOST must be one address');
  const brainPort = Number(process.env.OPENSTAR_BRAIN_PORT ?? 8792);
  // The typing box is only offered where OPENSTAR_CHAT=1 (the LAN page), not on the kiosk.
  const chat = process.env.OPENSTAR_CHAT === '1';
  createStaticServer(dist, { brainPort, chat }).listen(port, host, () =>
    console.log(`Openstar UI on http://${host}:${port}`),
  );
}
