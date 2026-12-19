import { BRAIN_URL } from '../config.ts';

const PLACEHOLDER = 'Ask Openstar…';

/**
 * Typing box for pages that are not the kiosk (LAN page, dev server). The answer is not shown
 * here: the brain speaks it, and subtitles + voice arrive through the usual event stream.
 */
export function createChat(
  root: HTMLElement,
  onBusy: (busy: boolean) => void,
  onGesture: () => void,
) {
  root.hidden = false;
  document.body.classList.add('has-chat');
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = PLACEHOLDER;
  input.maxLength = 1000;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Ask Openstar');
  const send = document.createElement('button');
  send.type = 'submit';
  send.setAttribute('aria-label', 'Send');
  send.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13M13 6l6 6-6 6"/></svg>';
  const form = document.createElement('form');
  form.append(input, send);
  root.append(form);

  let busy = false;
  let errorTimer = 0;
  const setBusy = (next: boolean) => {
    busy = next;
    root.classList.toggle('busy', next);
    input.disabled = next;
    send.disabled = next;
    onBusy(next);
  };
  const clearError = () => {
    root.classList.remove('err');
    input.placeholder = PLACEHOLDER;
  };
  input.addEventListener('keydown', onGesture);
  input.addEventListener('input', () => {
    clearTimeout(errorTimer);
    clearError();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    onGesture(); // typing and Enter count as a user action: unlock sound
    const message = input.value.trim();
    if (!message || busy) return;
    // Clear the box at once; on failure the text comes back (see below).
    input.value = '';
    setBusy(true);
    void (async () => {
      try {
        const response = await fetch(`${BRAIN_URL}/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ message }),
        });
        if (!response.ok) throw new Error(String(response.status));
      } catch {
        // Show the error where the text was; the text comes back after a few seconds.
        root.classList.add('err');
        input.placeholder = 'Cannot reach the brain. Try again in a few seconds.';
        clearTimeout(errorTimer);
        errorTimer = window.setTimeout(() => {
          clearError();
          if (!input.value) input.value = message;
        }, 5000);
      } finally {
        setBusy(false);
        input.focus();
      }
    })();
  });
}
