import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createStaticServer } from '../server/static-server.mjs';

const dir = mkdtempSync(join(tmpdir(), 'openstar-'));
writeFileSync(join(dir, 'index.html'), '<p>hi</p>');
const server = createStaticServer(dir);
let base = '';

beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true });
});

test('serves the page and health check, refuses paths outside the folder', async () => {
  expect((await fetch(`${base}/healthz`)).status).toBe(200);
  expect(await (await fetch(`${base}/`)).text()).toBe('<p>hi</p>');
  expect((await fetch(`${base}/..%2f..%2fetc%2fpasswd`)).status).toBe(404);
});

test('forwards only /events and /audio to the brain port', async () => {
  const { createServer } = await import('node:http');
  const brain = createServer((req, res) => res.end(`brain:${req.url}`));
  await new Promise<void>((done) => brain.listen(0, '127.0.0.1', done));
  const proxied = createStaticServer(dir, { brainPort: (brain.address() as AddressInfo).port });
  await new Promise<void>((done) => proxied.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(proxied.address() as AddressInfo).port}`;
  expect(await (await fetch(`${url}/events`)).text()).toBe('brain:/events');
  expect(await (await fetch(`${url}/audio/ab-1.mp3`)).text()).toBe('brain:/audio/ab-1.mp3');
  expect((await fetch(`${url}/chat`, { method: 'POST' })).status).toBe(404);
  proxied.close();
  brain.close();
});

test('forwards POST /chat only when chat is enabled, passing on just the message', async () => {
  const { createServer } = await import('node:http');
  const seen: string[] = [];
  const brain = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      seen.push(raw);
      res.setHeader('content-type', 'application/json');
      res.end('{"text":"ok"}');
    });
  });
  await new Promise<void>((done) => brain.listen(0, '127.0.0.1', done));
  const brainPort = (brain.address() as AddressInfo).port;
  const open = createStaticServer(dir, { brainPort, chat: true });
  await new Promise<void>((done) => open.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(open.address() as AddressInfo).port}`;
  const post = (body: string, headers: Record<string, string> = {}) =>
    fetch(`${url}/chat`, { method: 'POST', body, headers });
  expect((await post('{"message":" hi ","silent":true,"role":"admin"}')).status).toBe(200);
  expect(seen).toEqual(['{"message":"hi"}']);
  expect((await post('{"message":""}')).status).toBe(400);
  expect((await post('nope')).status).toBe(400);
  expect((await post('x'.repeat(5000))).status).toBe(413);
  expect((await post('{"message":"hi"}', { origin: 'http://evil.example' })).status).toBe(403);
  expect((await fetch(`${url}/chat`)).status).toBe(404);
  open.close();
  brain.close();
});

test('password gate: loopback open, other addresses need the password', async () => {
  const { networkInterfaces } = await import('node:os');
  const lan = Object.values(networkInterfaces())
    .flat()
    .find((n) => n && n.family === 'IPv4' && !n.internal)?.address;
  const guarded = createStaticServer(dir, { password: 'correct-horse-battery' });
  await new Promise<void>((r) => guarded.listen(0, '0.0.0.0', r));
  const { port } = guarded.address() as AddressInfo;
  const auth = (p: string) => ({ headers: { authorization: 'Basic ' + btoa('u:' + p) } });
  expect((await fetch(`http://127.0.0.1:${port}/healthz`)).status).toBe(200);
  if (lan) {
    expect((await fetch(`http://${lan}:${port}/healthz`)).status).toBe(401);
    expect((await fetch(`http://${lan}:${port}/healthz`, auth('wrong'))).status).toBe(401);
    expect(
      (await fetch(`http://${lan}:${port}/healthz`, auth('correct-horse-battery'))).status,
    ).toBe(200);
  }
  guarded.close();
});
