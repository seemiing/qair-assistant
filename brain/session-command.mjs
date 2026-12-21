// Spoken/typed "new session" command. Matches only when the whole utterance is the command,
// so a normal sentence that mentions "reset" never starts a new session.
const PHRASES = new Set([
  'new session',
  'start a new session',
  'start new session',
  'new conversation',
  'start a new conversation',
  'start new conversation',
  'start over',
  'lets start over',
  'reset conversation',
  'reset the conversation',
  'reset session',
  'reset the session',
  'clear the conversation',
  'clear conversation',
  'forget everything',
  'reset',
]);

/** True when `message` is only a request to begin a fresh conversation. @param {unknown} message */
export function isNewSessionCommand(message) {
  const text = String(message ?? '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:(?:hey|ok|okay)\s+)?(?:openstar\s+)?(?:please\s+)?/, '')
    .replace(/\s+please$/, '');
  return PHRASES.has(text);
}

export const NEW_SESSION_REPLY = 'Okay, starting a fresh conversation.';
