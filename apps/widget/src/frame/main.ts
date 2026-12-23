import type { FrameMessage } from '../messages';
import { LANGUAGES, type Language } from '../../../../packages/shared/src/languages';
import { textColorOn } from './color';
import { TEXTS } from './texts';

/**
 * The chat inside the iframe. It runs on our own origin. All text from the owner, the visitor
 * and the model is set with textContent, so it can never become code.
 */
interface Bot {
  name: string;
  color: string;
  greeting: string;
  hasLogo: boolean;
  /** Besides English. */
  languages: Language[];
}
interface Turn {
  question: string;
  answer: string | null;
}

const CLOSED = { width: 64, height: 64 };
const OPEN = { width: 380, height: 560 };

/** Every id is in the fixed page that the widget server sends. */
const get = (id: string) => document.getElementById(id) as HTMLElement;
const key = new URLSearchParams(location.search).get('bot') ?? '';
/** The browser sets the referrer, so the page around us cannot pretend to be another website. */
const site = URL.canParse(document.referrer) ? new URL(document.referrer).origin : '';
let token = '';
/** In English, also when the chat is in another language. */
const history: Turn[] = [];
let language: Language = 'en';
/** A function, because the visitor can change the language at any time. */
const text = () => TEXTS[language];
const problem = (code: string) => text().errors[code] ?? text().failed;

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

function show(className: string, content: string): HTMLElement {
  const item = document.createElement('p');
  item.className = className;
  item.dir = 'auto'; // each message keeps its own direction
  item.textContent = content;
  get('log').append(item);
  item.scrollIntoView({ block: 'end' });
  return item;
}

async function ask(question: string) {
  show('visitor', question);
  const waiting = show('bot waiting', text().searching);
  const send = () => post('/api/questions', { question, language, history: history.slice(-3) });
  try {
    let reply = await send();
    if (reply.status === 401 && (await startSession())) reply = await send(); // token expired
    if (reply.status !== 200) {
      const code = (reply.body as { error?: string }).error ?? '';
      waiting.remove();
      if (code === 'no_credits') showContactForm();
      show('bot', problem(code));
      return;
    }
    const { id, answer, sources, english } = reply.body as {
      id: string;
      answer: string | null;
      english: Turn;
      sources: { title: string; page: number }[];
    };
    waiting.remove();
    show('bot', answer ?? text().unknown);
    // The answer was translated, but the check found a changed fact or the wrong alphabet.
    if (language !== 'en' && answer !== null && answer === english.answer) {
      show('source', text().inEnglish);
    }
    for (const { title, page } of sources) {
      const item = show('source', '');
      const name = document.createElement('bdi'); // a title in another script stays in one piece
      name.textContent = title;
      item.dir = document.documentElement.dir;
      item.append(`${text().source}: `, name, page > 0 ? `, ${text().page} ${page}` : '');
    }
    if (answer !== null) showRating(id);
    history.push({
      question: english.question,
      answer: english.answer?.slice(0, 1000) ?? null,
    });
  } catch {
    waiting.remove();
    show('bot', text().lost);
  }
}

/** Tells the owner that an answer was wrong. */
function showRating(replyId: string) {
  const button = document.createElement('button');
  button.className = 'rating';
  button.textContent = text().notHelpful;
  button.addEventListener('click', () => {
    button.disabled = true;
    void post(`/api/replies/${encodeURIComponent(replyId)}/rating`, { helpful: false }).then(
      ({ status }) => {
        button.textContent = status === 200 ? text().thanks : text().notSent;
      },
      () => {
        button.textContent = text().notSent;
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
    show('bot', text().sent);
  } else show('bot', problem(code));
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
  const greeting = show('bot', bot.greeting);
  if (bot.languages.length === 0) return;
  const menu = get('language') as HTMLSelectElement;
  for (const code of ['en', ...bot.languages] as const) {
    const option = new Option(LANGUAGES[code].own, code);
    option.lang = code;
    menu.append(option);
  }
  menu.hidden = false;
  menu.addEventListener('change', () => {
    setLanguage(menu.value as Language);
    // The owner wrote the greeting in English. Other languages have a standard one.
    const hello = language === 'en' ? bot.greeting : text().greeting;
    if (get('log').childElementCount === 1) greeting.textContent = hello;
    else show('bot', hello);
  });
}

/** Changes every fixed text and the direction. Messages that are already there stay. */
function setLanguage(chosen: Language) {
  language = chosen;
  const { documentElement } = document;
  documentElement.lang = chosen;
  documentElement.dir = LANGUAGES[chosen].rightToLeft ? 'rtl' : 'ltr';
  const labels: Record<string, string> = {
    close: text().close,
    send: text().send,
    note: text().note,
    'email-label': text().email,
    'message-label': text().message,
    'send-message': text().sendMessage,
  };
  for (const [id, label] of Object.entries(labels)) get(id).textContent = label;
  get('open').ariaLabel = text().open;
  get('question').ariaLabel = text().question;
  get('language').ariaLabel = text().language;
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
      show('bot', text().lost);
    });
  });
  tell({ v: 1, type: 'ready' });
}

void start();
