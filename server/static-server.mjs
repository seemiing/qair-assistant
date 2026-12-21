import { createReadStream, readFileSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { appendFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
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
 * Long-poll relay of the brain's /events, for pages behind Cloudflare quick tunnels (they do not
 * pass server-sent events). Keeps the last 50 events with increasing ids.
 * @param {number} port brain port on 127.0.0.1
 */
function makeEventRelay(port) {
  /** @type {{ id: number, event: string, data: string }[]} */
  const events = [];
  let last = 0;
  /** @type {(() => void)[]} */
  let waiters = [];
  let started = false;
  const connect = () => {
    const upstream = httpRequest({ host: '127.0.0.1', port, path: '/events' }, (up) => {
      let buf = '';
      up.setEncoding('utf8');
      up.on('data', (chunk) => {
        buf += chunk;
        let at;
        while ((at = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, at);
          buf = buf.slice(at + 2);
          const event = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (!event || data === undefined) continue;
          events.push({ id: ++last, event, data });
          if (events.length > 50) events.shift();
          const wake = waiters;
          waiters = [];
          for (const w of wake) w();
        }
      });
      up.on('close', () => setTimeout(connect, 1000));
    });
    upstream.on('error', () => setTimeout(connect, 2000));
    upstream.end();
  };
  return (
    /** @type {import('node:http').IncomingMessage} */ req,
    /** @type {import('node:http').ServerResponse} */ res,
  ) => {
    if (!started) {
      started = true;
      connect();
    }
    const raw = new URL(req.url ?? '/', 'http://localhost').searchParams.get('after');
    const send = (/** @type {number} */ after) => {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ last, events: events.filter((e) => e.id > after) }));
    };
    if (raw === null) return send(last); // first call: just learn the current position
    const after = Number(raw);
    if (events.some((e) => e.id > after) || after > last) return send(after);
    const timer = setTimeout(() => {
      waiters = waiters.filter((w) => w !== wake);
      send(after);
    }, 20_000);
    const wake = () => (clearTimeout(timer), send(after));
    waiters.push(wake);
    res.on('close', () => (clearTimeout(timer), (waiters = waiters.filter((w) => w !== wake))));
  };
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
 * Wake word heard on a remote page: the brain greets (no body, same-origin posts only).
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {number} port brain port on 127.0.0.1
 */
function proxyWake(req, res, port) {
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) return void res.writeHead(403).end();
  const upstream = httpRequest({ host: '127.0.0.1', port, path: '/wake', method: 'POST' }, (up) => {
    res.writeHead(up.statusCode ?? 502, { 'content-type': 'application/json' });
    up.pipe(res);
  });
  upstream.on('error', () => void (res.headersSent || res.writeHead(502).end()));
  upstream.end();
}

/**
 * Test aid: stores one utterance (wav body) and its transcript under ~/.openstar/captures.
 * Same-origin posts only, 2 MB max, tag restricted to letters, digits, dash.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
async function saveCapture(req, res) {
  const done = (/** @type {number} */ code) => void res.writeHead(code).end();
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) return done(403);
  const query = new URL(req.url ?? '/', 'http://localhost').searchParams;
  const tag = (query.get('tag') ?? '').replace(/[^\w-]/g, '').slice(0, 40) || 'x';
  /** @type {Buffer[]} */
  const parts = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2_000_000) return done(413);
    parts.push(chunk);
  }
  const dir = join(homedir(), '.openstar', 'captures');
  await mkdir(dir, { recursive: true });
  const name = `${tag}-${Date.now()}`;
  await writeFile(join(dir, `${name}.wav`), Buffer.concat(parts));
  const line = { file: `${name}.wav`, text: query.get('text') ?? '', ms: Number(query.get('ms')) };
  await appendFile(join(dir, `${tag}.jsonl`), JSON.stringify(line) + '\n');
  done(204);
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * Password gate for connections that do not arrive on loopback (HTTP Basic, any user name).
 * Ten wrong tries from one address block it for 15 minutes.
 * @param {string} password
 */
function makeGuard(password) {
  const want = Buffer.from(password);
  /** @type {Map<string, { n: number, until: number }>} */
  const fails = new Map();
  return (
    /** @type {import('node:http').IncomingMessage} */ req,
    /** @type {import('node:http').ServerResponse} */ res,
  ) => {
    if (LOOPBACK.has(req.socket.localAddress ?? '')) return true;
    const ip = req.socket.remoteAddress ?? '?';
    const rec = fails.get(ip);
    if (rec && rec.n >= 10 && Date.now() < rec.until) {
      res.writeHead(429).end('too many attempts');
      return false;
    }
    const m = /^Basic (.+)$/.exec(req.headers.authorization ?? '');
    const given = Buffer.from(
      Buffer.from(m?.[1] ?? '', 'base64')
        .toString()
        .split(':')
        .slice(1)
        .join(':'),
    );
    if (given.length === want.length && timingSafeEqual(given, want)) {
      fails.delete(ip);
      return true;
    }
    if (m) fails.set(ip, { n: (rec?.n ?? 0) + 1, until: Date.now() + 15 * 60_000 });
    res
      .writeHead(401, { 'www-authenticate': 'Basic realm="Openstar", charset="UTF-8"' })
      .end('login required');
    return false;
  };
}

/**
 * @param {string} dir folder to serve
 * @param {{ brainPort?: number, chat?: boolean, password?: string }} [options] brain port: forward /events and /audio
 *   to it; chat: also forward POST /chat (LAN page only, never the kiosk)
 */
export function createStaticServer(dir, options = {}) {
  const root = resolve(dir);
  const guard = options.password ? makeGuard(options.password) : null;
  const poll = options.brainPort ? makeEventRelay(options.brainPort) : null;
  return createServer(async (req, res) => {
    try {
      if (guard && !guard(req, res)) return;
      const only = (req.url ?? '/').split('?')[0] ?? '/';
      if (poll && req.method === 'GET' && only === '/poll') return poll(req, res);
      if (options.brainPort && req.method === 'GET' && PROXIED.test(only))
        return proxyToBrain(req, res, options.brainPort);
      if (options.brainPort && options.chat && req.method === 'POST' && only === '/chat')
        return await proxyChat(req, res, options.brainPort);
      if (options.brainPort && options.chat && req.method === 'POST' && only === '/wake')
        return proxyWake(req, res, options.brainPort);
      if (req.method === 'POST' && only === '/capture') return await saveCapture(req, res);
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
  // OPENSTAR_PASSWORD_FILE makes the page also reachable on one outside-facing address
  // (OPENSTAR_PUBLIC_HOST, e.g. the LAN IP the router forwards to), always behind that password.
  const pwFile = process.env.OPENSTAR_PASSWORD_FILE;
  const password = pwFile ? readFileSync(pwFile, 'utf8').trim() : undefined;
  if (pwFile && password && password.length < 12) throw new Error('password too short');
  const server = createStaticServer(dist, { brainPort, chat, password });
  server.listen(port, host, () => console.log(`Openstar UI on http://${host}:${port}`));
  const pub = process.env.OPENSTAR_PUBLIC_HOST;
  if (pub) {
    if (!password) throw new Error('OPENSTAR_PUBLIC_HOST needs OPENSTAR_PASSWORD_FILE');
    if (pub === '0.0.0.0' || pub === '::')
      throw new Error('OPENSTAR_PUBLIC_HOST must be one address');
    createStaticServer(dist, { brainPort, chat, password }).listen(port, pub, () =>
      console.log(`Openstar UI (password) on http://${pub}:${port}`),
    );
  }
}
