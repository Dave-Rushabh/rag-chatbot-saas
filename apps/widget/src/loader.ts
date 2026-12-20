import { parseFrameMessage } from './messages';

/** Set when the file is built, so a customer's page cannot point it somewhere else. */
declare const __FRAME_ORIGIN__: string;

/**
 * This small script runs on customers' websites. It only opens an iframe on our own origin,
 * so the customer's page and the chat cannot read each other.
 * Keep it small: every change here means a new script tag for every customer.
 */
function start() {
  const key = document.currentScript?.dataset['bot'] ?? '';
  // A public key names the bot. It is not a secret and gives no permission.
  if (!/^pub_[A-Za-z0-9]{16,64}$/.test(key)) {
    console.error('Chat widget: the data-bot value is missing or wrong.');
    return;
  }

  const frame = document.createElement('iframe');
  frame.src = `${__FRAME_ORIGIN__}/frame?bot=${key}`;
  frame.title = 'Chat';
  // allow-same-origin keeps the frame on OUR origin, which differs from the customer's.
  // The frame cannot open windows, move the customer's page or start downloads.
  frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-same-origin');
  frame.referrerPolicy = 'origin';
  // Single properties, not a style attribute, so a strict customer policy allows them.
  Object.assign(frame.style, {
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    width: 'min(380px, calc(100vw - 32px))',
    height: '80px',
    border: '0',
    visibility: 'hidden',
    zIndex: '2147483000',
  });

  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    // Both checks are needed: the right origin AND exactly this iframe.
    if (event.origin !== __FRAME_ORIGIN__ || event.source !== frame.contentWindow) return;
    const message = parseFrameMessage(event.data);
    if (message?.type === 'ready') frame.style.visibility = 'visible';
    if (message?.type === 'resize') frame.style.height = `${message.height}px`;
  });

  const mount = () => {
    document.body.append(frame);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
}

start();
