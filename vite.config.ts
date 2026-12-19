import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

// Dev server (npm run dev): same-origin paths go to the local brain, like the LAN page server does.
const BRAIN = process.env.OPENSTAR_BRAIN_URL ?? 'http://127.0.0.1:8792';

const TYPES: Record<string, string> = {
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
};

/**
 * ONNX Runtime loads its own .mjs/.wasm files at run time. Vite's dev server would try to
 * transform them ("?import"), so serve public/voice-assets untouched.
 */
function rawVoiceAssets(): Plugin {
  const root = join(process.cwd(), 'public', 'voice-assets');
  return {
    name: 'openstar-raw-voice-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split('?')[0] ?? '');
        if (!path.startsWith('/voice-assets/')) return next();
        const file = normalize(join(root, path.slice('/voice-assets/'.length)));
        if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [rawVoiceAssets()],
  worker: { format: 'es' },
  optimizeDeps: {
    include: ['@ricky0123/vad-web', 'onnxruntime-web/wasm'],
    exclude: ['@huggingface/transformers'],
  },
  server: {
    port: Number(process.env.OPENSTAR_DEV_PORT ?? 5173),
    proxy: { '/events': BRAIN, '/audio': BRAIN, '/chat': BRAIN, '/wake': BRAIN },
  },
});
