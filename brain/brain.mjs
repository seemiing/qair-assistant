// Openstar brain: long-lived process that hosts OpenClaw lite and answers chat requests.
// Run with Node >= 24 (see ../.tools). HTTP API on 127.0.0.1 only.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { splitSentences, styleOf, synthesize } from './speech.mjs';
import { openDb, createRag, GUEST } from '../server/rag/access.mjs';
import { buildContext } from './rag-context.mjs';
import { warmUp, wakeReply } from './fast-llm.mjs';
import { isNewSessionCommand, NEW_SESSION_REPLY } from './session-command.mjs';

const home = os.homedir();
const root = process.env.OPENSTAR_HOME ?? path.join(home, '.openstar');
process.env.OPENCLAW_STATE_DIR ??= path.join(root, 'state');
process.env.OPENCLAW_CONFIG_PATH ??= path.join(root, 'openclaw.json');
const lite = process.env.OPENSTAR_OPENCLAW_DIR ?? path.join(home, 'projects/openclaw');
const port = Number(process.env.OPENSTAR_BRAIN_PORT ?? 8792);
const workspace = path.join(root, 'workspace');
// Current OpenClaw session. A "new session" command switches to a fresh id; the old transcript
// stays on disk (nothing is deleted). After a brain restart it falls back to the default id.
let SESSION = 'openstar-main';
const STYLE =
  'You are Openstar, a voice assistant shown on a TV. Reply in short, plain spoken English sentences. No markdown, no lists, no emoji.';

const { agentCommandFromIngress } = await import(`${lite}/dist/plugin-sdk/agent-runtime.js`);

// Knowledge base (RAG). The kiosk is always a visitor (role 0): the principal comes from this
// connection, never from the request body or the model. Student/admin access needs a login
// that does not exist yet, so it is not wired here.
const ragDb =
  process.env.OPENSTAR_RAG_DB ??
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'rag.db');
const rag = fs.existsSync(ragDb) ? createRag(openDb(ragDb)) : null;
if (!rag) console.log(`no RAG database at ${ragDb}; answering without the knowledge base`);

let queue = Promise.resolve();
function ask(message, extra = '') {
  const run = queue.then(async () => {
    const t0 = Date.now();
    elog('agent', 'run start');
    const r = await agentCommandFromIngress({
      message,
      agentId: 'main',
      sessionId: SESSION,
      allowModelOverride: false,
      senderIsOwner: true,
      deliver: false,
      thinking: process.env.OPENSTAR_THINKING || 'off',
      extraSystemPrompt: extra ? `${STYLE}\n\n${extra}` : STYLE,
    }).catch((e) => {
      elog('error', `agent failed: ${e?.message ?? e}`);
      throw e;
    });
    const text = (r?.payloads ?? [])
      .map((p) => p.text)
      .filter(Boolean)
      .join('\n')
      .trim();
    elog('agent', `reply ${text.length} chars (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    return { text, ms: Date.now() - t0 };
  });
  queue = run.catch(() => {});
  return run;
}

// --- Kiosk side: server-sent events carry sentences, audio is fetched by URL. ---
const clients = new Set();
const audio = new Map(); // id -> { mp3, timer }
const ORIGINS = new Set([
  'http://127.0.0.1:8791',
  'http://127.0.0.1:8790',
  'http://localhost:8791',
  'http://localhost:8790',
]);
// The installer may serve the kiosk page on another port (OPENSTAR_PORT).
if (process.env.OPENSTAR_PORT) {
  ORIGINS.add(`http://127.0.0.1:${process.env.OPENSTAR_PORT}`);
  ORIGINS.add(`http://localhost:${process.env.OPENSTAR_PORT}`);
}
function emit(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(msg);
}
/** One short line for the page's OpenClaw log panel (event "log"). */
function elog(kind, text) {
  emit('log', { t: Date.now(), kind, text: String(text).slice(0, 120) });
}
/** Sentences to have ready before the voice starts (OPENSTAR_PREBUFFER, default 3). */
const PREBUFFER = Math.max(1, Number(process.env.OPENSTAR_PREBUFFER ?? 3));
function speak(text, prepared) {
  const replyId = randomUUID();
  const sentences = splitSentences(text);
  elog('tts', `${sentences.length} sentence${sentences.length === 1 ? '' : 's'}`);
  // Show the first sentence at once; its voice follows once Edge TTS has produced it.
  emit('reply', {
    replyId,
    sentences: sentences.map((s) => ({ text: s, style: styleOf(s) })),
  });
  // Start every synthesis at once, announce them in order.
  const jobs = sentences.map((s) =>
    (prepared?.get(s) ?? synthesize(s)).catch(
      (e) => (console.error('tts failed:', e?.message ?? e), null),
    ),
  );
  (async () => {
    // Hold the voice until the first few sentences are synthesized, so playback does not stall
    // between them (a later sentence is usually ready by the time an earlier one ends).
    await Promise.all(jobs.slice(0, PREBUFFER));
    for (const [i, s] of sentences.entries()) {
      const mp3 = await jobs[i];
      if (!mp3) continue;
      const id = `${replyId}-${i}`;
      audio.set(id, { mp3, timer: setTimeout(() => audio.delete(id), 10 * 60_000) });
      emit('sentence', {
        replyId,
        index: i,
        last: i === sentences.length - 1,
        text: s,
        style: styleOf(s),
        audio: `/audio/${id}.mp3`,
      });
    }
  })();
}

let ready = false;
const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && ORIGINS.has(origin)) res.setHeader('access-control-allow-origin', origin);
  if (req.method === 'GET' && req.url === '/events') {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => (clearInterval(ping), clients.delete(res)));
    return;
  }
  const audioMatch = req.method === 'GET' && /^\/audio\/([\w-]+)\.mp3$/.exec(req.url ?? '');
  if (audioMatch) {
    const hit = audio.get(audioMatch[1]);
    if (!hit) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': hit.mp3.length });
    return void res.end(hit.mp3);
  }
  // CORS preflight for the JSON POSTs the page makes straight to the brain (kiosk origin).
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-methods': 'POST, GET',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '600',
    });
    return res.end();
  }
  const send = (code, body) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET' && req.url === '/healthz') return send(ready ? 200 : 503, { ready });
  // Wake word heard: answer with a plain LLM greeting (no agent loop). Not queued behind /chat.
  // Greetings are generated and synthesized ahead of time, so the answer starts at once.
  if (req.method === 'POST' && req.url === '/wake') {
    elog('wake', 'wake word heard');
    const ready = wakePool.shift();
    refillWakePool();
    const reply = ready ?? (await wakeReply());
    speak(reply.text, ready ? new Map([[reply.text, Promise.resolve(ready.mp3)]]) : undefined);
    return send(200, { text: reply.text, ms: reply.ms, source: ready ? 'prepared' : reply.source });
  }
  if (req.method === 'POST' && req.url === '/chat') {
    let raw = '';
    for await (const c of req) {
      raw += c;
      if (raw.length > 20000) return send(413, { error: 'too large' });
    }
    let message;
    let body;
    try {
      body = JSON.parse(raw);
      message = String(body.message ?? '').trim();
    } catch {
      return send(400, { error: 'bad json' });
    }
    if (!message) return send(400, { error: 'empty message' });
    elog('ask', message);
    if (isNewSessionCommand(message)) {
      elog('session', 'new session');
      SESSION = `openstar-main-${Date.now()}`;
      console.log(`new session: ${SESSION}`);
      if (!body.silent) speak(NEW_SESSION_REPLY);
      return send(200, { text: NEW_SESSION_REPLY, ms: 0, session: SESSION });
    }
    try {
      const context = rag ? buildContext(rag, GUEST, message) : '';
      if (rag)
        elog(
          'rag',
          context.startsWith('Knowledge base: no matching') ? 'no match' : 'context added',
        );
      const answer = await ask(message, context);
      if (answer.text && !body.silent) speak(answer.text);
      return send(200, answer);
    } catch (e) {
      return send(500, { error: String(e?.message ?? e) });
    }
  }
  send(404, { error: 'not found' });
});
server.listen(port, '127.0.0.1', () =>
  console.log(`brain listening on 127.0.0.1:${port}, warming up...`),
);

// The agent would ask a new owner to name it; this assistant already has a name.
const identity = path.join(workspace, 'IDENTITY.md');
fs.mkdirSync(workspace, { recursive: true });
if (!fs.existsSync(identity)) {
  fs.writeFileSync(
    identity,
    '# IDENTITY.md\n- Name: Openstar\n- Role: voice assistant on a home TV kiosk\n- Style: short, warm, plain spoken English; no markdown, no emoji\n',
  );
}

/** Greetings (text + mp3) made ahead of time by the fast model. */
const WAKE_POOL_SIZE = 4;
const wakePool = [];
let refilling = false;
async function refillWakePool() {
  if (refilling) return;
  refilling = true;
  try {
    for (let tries = 0; wakePool.length < WAKE_POOL_SIZE && tries < WAKE_POOL_SIZE * 2; tries++) {
      const reply = await wakeReply();
      if (reply.source !== 'llm' || wakePool.some((p) => p.text === reply.text)) continue;
      const [sentence] = splitSentences(reply.text);
      if (!sentence) continue;
      wakePool.push({ ...reply, text: sentence, mp3: await synthesize(sentence) });
    }
  } catch (e) {
    console.error('wake pool:', e?.message ?? e);
  } finally {
    refilling = false;
  }
}

// Keep the fast model loaded, in parallel with the agent warm-up below.
warmUp().then((ok) => {
  console.log(
    ok ? 'fast model loaded' : 'fast model not available (wake replies use fixed phrases)',
  );
  if (ok) void refillWakePool();
});

// Warm-up turn so the first real question is not slow.
const w0 = Date.now();
ask('Say ready.')
  .then(() => {
    fs.rmSync(path.join(workspace, 'BOOTSTRAP.md'), { force: true });
    ready = true;
    console.log(`brain ready (warm-up ${((Date.now() - w0) / 1000).toFixed(1)}s)`);
  })
  .catch((e) => console.error('warm-up failed:', e?.message ?? e));

for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => server.close(() => process.exit(0)));
