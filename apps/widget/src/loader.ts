import { parseFrameMessage } from './messages';

/** The version of this file. Set when the file is built. */
declare const __VERSION__: string;

/**
 * This small script runs on customers' websites. It only opens an iframe on our own origin,
 * so the customer's page and the chat cannot read each other.
 * Keep it small: every change here means a new version and a new script tag for customers.
 */
function start() {
  const script = document.currentScript;
  if (!(script instanceof HTMLScriptElement)) return;
  const key = script.dataset['bot'] ?? '';
  // A public key names the bot. It is not a secret and gives no permission.
  if (!/^pub_[A-Za-z0-9]{32}$/.test(key)) {
    console.error('Chat widget: the data-bot value is missing or wrong.');
    return;
  }

  // The chat comes from the same origin as this file. So the file is the same for every
  // installation, and one integrity hash fits all.
  const { origin } = new URL(script.src);
  const frame = document.createElement('iframe');
  frame.src = `${origin}/frame?bot=${key}&v=${__VERSION__}`;
  frame.title = 'Chat';
  // allow-same-origin keeps the frame on OUR origin, which differs from the customer's.
  // The frame cannot open windows, move the customer's page or start downloads.
  frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-same-origin');
  frame.referrerPolicy = 'origin'; // tells the chat which website it is on, without the path
  // Single properties, not a style attribute, so a strict customer policy allows them.
  Object.assign(frame.style, {
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    width: '64px',
    height: '64px',
    maxWidth: 'calc(100vw - 32px)',
    maxHeight: 'calc(100vh - 32px)',
    border: '0',
    visibility: 'hidden',
    colorScheme: 'normal',
    zIndex: '2147483000',
  });

  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    // Both checks are needed: the right origin AND exactly this iframe.
    if (event.origin !== origin || event.source !== frame.contentWindow) return;
    const message = parseFrameMessage(event.data);
    if (message?.type === 'ready') frame.style.visibility = 'visible';
    if (message?.type === 'resize') {
      frame.style.width = `${message.width}px`;
      frame.style.height = `${message.height}px`;
    }
  });

  const mount = () => {
    document.body.append(frame);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
}

start();
