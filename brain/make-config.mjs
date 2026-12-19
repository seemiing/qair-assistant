// Writes the brain's own OpenClaw config (provider, model, workspace) with mode 600.
// Values come from the environment so a key never shows up in a process list:
//   OPENSTAR_API_KEY, OPENSTAR_BASE_URL, OPENSTAR_MODEL, OPENSTAR_PROVIDER (default 9router)
// OPENSTAR_FROM_OPENCLAW=<path to an existing openclaw.json> fills in whatever is missing
// (read only: that file is never changed).
// Usage: node make-config.mjs <openstar home dir>
import fs from 'node:fs';
import path from 'node:path';

const home = process.argv[2];
if (!home) {
  console.error('usage: make-config.mjs <openstar home dir>');
  process.exit(2);
}
const provider = process.env.OPENSTAR_PROVIDER || '9router';
let { OPENSTAR_BASE_URL: baseUrl, OPENSTAR_MODEL: model, OPENSTAR_API_KEY: apiKey } = process.env;

const source = process.env.OPENSTAR_FROM_OPENCLAW;
if (source && (!baseUrl || !model || !apiKey)) {
  const existing = JSON.parse(fs.readFileSync(source, 'utf8'));
  const p = existing?.models?.providers?.[provider];
  if (!p) throw new Error(`${source} has no "${provider}" provider`);
  baseUrl ||= p.baseUrl;
  apiKey ||= p.apiKey;
  const wanted = existing?.agents?.defaults?.model;
  const configured = typeof wanted === 'string' ? wanted : wanted?.primary;
  model ||= configured?.startsWith(`${provider}/`)
    ? configured.slice(provider.length + 1)
    : p.models?.[0]?.id;
}
if (!baseUrl || !model || !apiKey) throw new Error('need a base URL, a model and an API key');
if (!/^https?:\/\//.test(baseUrl)) throw new Error('base URL must start with http:// or https://');

const config = {
  models: {
    providers: {
      [provider]: {
        baseUrl,
        apiKey,
        api: 'openai-completions',
        models: [
          { id: model, name: model, input: ['text'], contextWindow: 128000, maxTokens: 4096 },
        ],
      },
    },
  },
  agents: { defaults: { model: `${provider}/${model}`, workspace: path.join(home, 'workspace') } },
  // A voice kiosk has no use for these; fewer tools also means a shorter prompt.
  tools: { deny: ['progress_card', 'openclaw', 'session_project', 'github_search', 'github_read'] },
  gateway: { mode: 'local', port: 19101, bind: 'loopback' },
  discovery: { mdns: { mode: 'off' } },
  update: { checkOnStart: false },
};
fs.mkdirSync(home, { recursive: true, mode: 0o700 });
const target = path.join(home, 'openclaw.json');
fs.writeFileSync(target, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
fs.chmodSync(target, 0o600);
console.log(`wrote ${target} (provider ${provider}, model ${model})`);
