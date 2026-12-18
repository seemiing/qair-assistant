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
