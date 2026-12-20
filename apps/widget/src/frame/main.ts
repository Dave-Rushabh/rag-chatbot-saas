import type { FrameMessage } from '../messages';
import { textColorOn } from './color';

/**
 * The chat inside the iframe. It runs on our own origin. All text from the owner, the visitor
 * and the model is set with textContent, so it can never become code.
 */
interface Bot {
  name: string;
  color: string;
  greeting: string;
  hasLogo: boolean;
}
interface Turn {
  question: string;
  answer: string | null;
}

const MESSAGES: Record<string, string> = {
  slow_down: 'That was a lot of questions. Please wait a minute.',
  bot_is_resting: 'The assistant has reached its limit for today. Please contact us directly.',
  no_credits: 'I cannot answer now. Leave a message, and the owner will see it.',
  bad_message: 'Please check your email address and message.',
  bad_question: 'Please write a question of 3 to 500 characters.',
  not_allowed_here: 'The chat is not available on this website.',
};
const CLOSED = { width: 64, height: 64 };
const OPEN = { width: 380, height: 560 };

/** Every id is in the fixed page that the widget server sends. */
const get = (id: string) => document.getElementById(id) as HTMLElement;
const key = new URLSearchParams(location.search).get('bot') ?? '';
/** The browser sets the referrer, so the page around us cannot pretend to be another website. */
const site = URL.canParse(document.referrer) ? new URL(document.referrer).origin : '';
let token = '';
const history: Turn[] = [];

const tell = (message: FrameMessage) => {
  window.parent.postMessage(message, site);
};

async function post(path: string, body: object): Promise<{ status: number; body: unknown }> {
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

/** Gets a new token. It is kept in memory only, never in cookies or storage. */
async function startSession(): Promise<Bot | null> {
  token = '';
  const reply = await post('/api/sessions', { key, site });
  if (reply.status !== 200) return null;
  const session = reply.body as { token: string; bot: Bot };
  token = session.token;
  return session.bot;
}

function show(className: string, text: string): HTMLElement {
  const item = document.createElement('p');
  item.className = className;
  item.textContent = text;
  get('log').append(item);
  item.scrollIntoView({ block: 'end' });
  return item;
}

async function ask(question: string) {
  show('visitor', question);
  const waiting = show('bot waiting', 'Searching the documents');
  const send = () => post('/api/questions', { question, history: history.slice(-3) });
  try {
    let reply = await send();
    if (reply.status === 401 && (await startSession())) reply = await send(); // token expired
    if (reply.status !== 200) {
      const code = (reply.body as { error?: string }).error ?? '';
      waiting.remove();
      if (code === 'no_credits') showContactForm();
      show('bot', MESSAGES[code] ?? 'Something went wrong. Please try again.');
      return;
    }
    const { id, answer, sources } = reply.body as {
      id: string;
      answer: string | null;
      sources: { title: string; page: number }[];
    };
    waiting.remove();
    show('bot', answer ?? "I don't know. I could not find this in the documents.");
    for (const { title, page } of sources) {
      show('source', page > 0 ? `Source: ${title}, page ${page}` : `Source: ${title}`);
    }
    if (answer !== null) showRating(id);
    history.push({ question, answer: answer?.slice(0, 1000) ?? null });
  } catch {
    waiting.remove();
    show('bot', 'The connection was lost. Please try again.');
  }
}

/** Tells the owner that an answer was wrong. */
function showRating(replyId: string) {
  const button = document.createElement('button');
  button.className = 'rating';
  button.textContent = 'This did not help';
  button.addEventListener('click', () => {
    button.disabled = true;
    void post(`/api/replies/${encodeURIComponent(replyId)}/rating`, { helpful: false }).then(
      ({ status }) => {
        button.textContent = status === 200 ? 'Thank you, the owner will see this' : 'Not sent';
      },
      () => {
        button.textContent = 'Not sent';
      },
    );
  });
  get('log').append(button);
}

function showContactForm() {
  get('form').hidden = true;
  get('contact').hidden = false;
}

async function sendMessage() {
  const email = (get('email') as HTMLInputElement).value;
  const message = (get('message') as HTMLTextAreaElement).value;
  const send = () => post('/api/messages', { email, message });
  let reply = await send();
  if (reply.status === 401 && (await startSession())) reply = await send();
  const code = (reply.body as { error?: string }).error ?? '';
  if (reply.status === 200) {
    get('contact').hidden = true;
    show('bot', 'Thank you. Your message was sent.');
  } else show('bot', MESSAGES[code] ?? 'Your message was not sent. Please try again.');
}

function setOpen(open: boolean) {
  get('panel').hidden = !open;
  get('open').hidden = open;
  tell({ v: 1, type: 'resize', ...(open ? OPEN : CLOSED) });
  get(open ? 'question' : 'open').focus();
}

function decorate(bot: Bot) {
  document.title = bot.name;
  get('name').textContent = bot.name;
  // Single properties, so the strict policy of this page needs no exception for styles.
  document.documentElement.style.setProperty('--brand', bot.color);
  document.documentElement.style.setProperty('--on-brand', textColorOn(bot.color));
  if (bot.hasLogo) {
    const logo = get('logo') as HTMLImageElement;
    logo.src = `/logo?bot=${encodeURIComponent(key)}`;
    logo.hidden = false;
  }
  show('bot', bot.greeting);
}

async function start() {
  if (!site || window.parent === window) return; // opened alone, not on a website
  if (window.parent !== window.top) return; // the website itself is inside another page
  const bot = await startSession().catch(() => null);
  if (!bot) return; // stays invisible on the customer's page
  decorate(bot);
  get('open').addEventListener('click', () => {
    setOpen(true);
  });
  get('close').addEventListener('click', () => {
    setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !get('panel').hidden) setOpen(false);
  });
  get('form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = get('question') as HTMLInputElement;
    const button = get('send') as HTMLButtonElement;
    const question = input.value.trim();
    if (question.length < 3 || button.disabled) return;
    input.value = '';
    button.disabled = true;
    void ask(question).finally(() => {
      button.disabled = false;
    });
  });
  get('contact').addEventListener('submit', (event) => {
    event.preventDefault();
    sendMessage().catch(() => {
      show('bot', 'The connection was lost. Please try again.');
    });
  });
  tell({ v: 1, type: 'ready' });
}

void start();
