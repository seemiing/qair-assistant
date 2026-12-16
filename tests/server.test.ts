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
