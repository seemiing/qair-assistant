import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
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
};

/** @param {string} dir folder to serve */
export function createStaticServer(dir) {
  const root = resolve(dir);
  return createServer(async (req, res) => {
    try {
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
  // Localhost only: the UI must never be reachable from the network.
  createStaticServer(dist).listen(port, '127.0.0.1', () =>
    console.log(`Openstar UI on http://127.0.0.1:${port}`),
  );
}
