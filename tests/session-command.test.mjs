import { describe, expect, it } from 'vitest';
import { isNewSessionCommand } from '../brain/session-command.mjs';

describe('isNewSessionCommand', () => {
  it.each([
    'New session',
    'new session.',
    'Start over!',
    "Let's start over",
    'Reset conversation',
    'reset the conversation please',
    'Openstar, new conversation',
    'hey openstar start a new session',
    'Reset.',
    'forget everything',
  ])('accepts %j', (s) => expect(isNewSessionCommand(s)).toBe(true));

  it.each([
    'reset my password',
    'how do I reset the soil sensor',
    'tell me about the new session schedule',
    'start over from the second step',
    'can you reset',
    '',
  ])('rejects %j', (s) => expect(isNewSessionCommand(s)).toBe(false));
});
