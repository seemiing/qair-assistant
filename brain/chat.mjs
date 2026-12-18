// Terminal chat client for the brain. Usage: node brain/chat.mjs ["one-shot question"]
import readline from 'node:readline';
const base = `http://127.0.0.1:${process.env.OPENSTAR_BRAIN_PORT ?? 8792}`;
async function ask(message) {
  const r = await fetch(`${base}/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.status);
  return j;
}
const once = process.argv.slice(2).join(' ');
if (once) {
  const j = await ask(once);
  console.log(j.text, `\n(${(j.ms / 1000).toFixed(1)}s)`);
} else {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: 'you> ',
  });
  rl.prompt();
  for await (const line of rl) {
    if (line.trim()) {
      try {
        const j = await ask(line);
        console.log(`openstar> ${j.text} (${(j.ms / 1000).toFixed(1)}s)`);
      } catch (e) {
        console.log('error:', e.message);
      }
    }
    rl.prompt();
  }
}
