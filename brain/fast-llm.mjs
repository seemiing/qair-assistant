// Fast path for the wake word: a plain LLM call (no agent loop, no tools, no history) to a local
// Ollama model. Used for the short spoken acknowledgement after "Wake up Marvin", and to keep the
// model loaded in memory so the first real question is not slowed by a cold start.
const HOST = process.env.OPENSTAR_FAST_HOST ?? 'http://127.0.0.1:11434';
const MODEL = process.env.OPENSTAR_FAST_MODEL ?? 'qwen3.5:4b';
const KEEP_ALIVE = process.env.OPENSTAR_FAST_KEEP_ALIVE ?? '30m';
/** Spoken when the model is slow or unreachable, so the wake word never goes unanswered. */
const FALLBACKS = ['Yes?', "I'm listening.", 'Go ahead.', 'I\u2019m here.'];

const SYSTEM =
  'You are Marvin, the voice assistant also called Openstar, shown on a TV. Reply in plain spoken English. No markdown, no emoji, no quotes.';
const WAKE_PROMPT =
  'The user just said your wake phrase. Reply with one very short greeting of at most six words that shows you are listening. Vary the wording.';

/** @param {string} prompt @param {number} timeoutMs */
async function chat(prompt, timeoutMs) {
  const response = await fetch(`${HOST}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model: MODEL,
      stream: false,
      think: false,
      keep_alive: KEEP_ALIVE,
      options: { num_predict: 24, temperature: 0.8 },
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!response.ok) throw new Error(`ollama ${response.status}`);
  const data = await response.json();
  return String(data.message?.content ?? '')
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/["*_`]/g, '')
    .trim();
}

/** Short acknowledgement after the wake phrase. Never throws; falls back to a fixed phrase. */
export async function wakeReply(timeoutMs = 2500) {
  const t0 = Date.now();
  try {
    const text = await chat(WAKE_PROMPT, timeoutMs);
    if (text && text.length < 80) return { text, ms: Date.now() - t0, source: 'llm' };
  } catch {
    // fall through
  }
  const text = FALLBACKS[Math.floor(Math.random() * FALLBACKS.length)];
  return { text, ms: Date.now() - t0, source: 'fallback' };
}

/** Loads the model into memory (best effort, errors ignored). */
export async function warmUp() {
  try {
    await chat('Say ready.', 30000);
    return true;
  } catch {
    return false;
  }
}
