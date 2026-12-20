import express, { type Request, type Response } from 'express';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Serves the loader and the chat iframe on their own origin. It has no Clerk code, no owner
 * cookies, no database and no secrets.
 */
export interface WidgetServerOptions {
  apiUrl: string;
  /** Versions that must stop working, for example after a bad release. */
  disabledVersions: string[];
  /** How many proxies in front of this server may name the visitor's address. */
  trustedProxies: number;
}

const path = (name: string) => fileURLToPath(new URL(`../../${name}`, import.meta.url));
const FRAME_HTML = `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Chat</title>
<link rel="stylesheet" href="/frame.css">
<script src="/frame.js" defer></script>
</head>
<body>
<button id="open" aria-label="Open chat">
<svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 4h16v12H10l-5 5v-5H4z"/></svg>
</button>
<section id="panel" aria-labelledby="name" hidden>
<header><img id="logo" alt="" hidden><h1 id="name" dir="auto"></h1><select id="language" aria-label="Language" hidden></select><button id="close">Close</button></header>
<div id="log" role="log"></div>
<form id="form"><input id="question" aria-label="Your question" maxlength="500" autocomplete="off" dir="auto"><button id="send">Send</button></form>
<form id="contact" hidden>
<label for="email" id="email-label">Your email address</label><input id="email" type="email" required maxlength="254" autocomplete="email" dir="ltr">
<label for="message" id="message-label">Your message</label><textarea id="message" rows="3" required maxlength="2000" dir="auto"></textarea>
<button id="send-message">Send message</button>
</form>
<p id="note">Answers are written by AI and can be wrong. Questions are kept for 30 days.</p>
</section>
</body>
</html>`;

export function createWidgetServer(options: WidgetServerOptions) {
  // Read once, at start. A request can only choose from these, never name a path.
  const loaders = new Map(
    readdirSync(path('releases'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !options.disabledVersions.includes(entry.name))
      .map((entry) => [entry.name, readFileSync(path(`releases/${entry.name}/loader.js`))]),
  );
  const script = readFileSync(path('dist/public/frame.js'));
  const style = readFileSync(path('dist/public/frame-style.css'));

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', options.trustedProxies);
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    });
    next();
  });

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/widget/:version/loader.js', (req, res) => {
    const file = loaders.get(req.params.version);
    if (!file) {
      res.status(404).end();
      return;
    }
    res.set({
      // Any website may load it. "crossorigin" and the integrity hash need this header.
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    res.type('text/javascript').send(file);
  });

  app.get('/frame.js', (_req, res) => {
    res.set('Cache-Control', 'no-cache').type('text/javascript').send(script);
  });
  app.get('/frame.css', (_req, res) => {
    res.set('Cache-Control', 'no-cache').type('text/css').send(style);
  });

  app.get('/frame', async (req, res) => {
    const { bot, v: version } = req.query;
    // The loader can stay in a browser's cache for a year. The frame is never cached, so a
    // disabled version stops here.
    const known = typeof version === 'string' && loaders.has(version);
    const sites = known && typeof bot === 'string' ? await sitesOf(options.apiUrl, bot) : [];
    // The browser names the website around the chat. A page cannot change that header, so a
    // copied script tag gets nothing here. A program can fake it: see docs/security.md.
    const around = req.get('referer') ?? '';
    const isOurs = URL.canParse(around) && sites.includes(new URL(around).origin);
    if (!isOurs || req.get('sec-fetch-dest') !== 'iframe') {
      if (!isOurs && URL.canParse(around) && req.get('sec-fetch-dest') === 'iframe') {
        report(options.apiUrl, { key: bot, site: new URL(around).origin }, req);
      }
      res.status(403).type('text/plain').send('The chat is not available.');
      return;
    }
    res.set({
      'Cache-Control': 'no-store',
      // The second check, by the browser. Every page around the chat must be on this list, so
      // another website cannot put the owner's whole page in an iframe either.
      'Content-Security-Policy': [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self'",
        "connect-src 'self'",
        "form-action 'none'",
        "base-uri 'none'",
        `frame-ancestors ${sites.join(' ')}`,
      ].join('; '),
    });
    res.type('html').send(FRAME_HTML);
  });

  app.get('/logo', async (req, res) => {
    const url = new URL('/visitor/logo', options.apiUrl);
    url.searchParams.set('key', typeof req.query['bot'] === 'string' ? req.query['bot'] : '');
    const reply = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5_000) });
    const type = reply.headers.get('content-type') ?? '';
    if (!reply.ok || !/^image\/(png|jpeg|webp)$/.test(type)) {
      res.status(404).end();
      return;
    }
    res.set('Cache-Control', 'private, max-age=300').type(type);
    res.send(Buffer.from(await reply.arrayBuffer()));
  });

  // Passes exactly four kinds of requests to the API, with the visitor's address.
  const json = express.raw({ type: 'application/json', limit: '32kb', inflate: false });
  app.post('/api/sessions', json, forward(options.apiUrl, '/visitor/sessions', 10_000));
  app.post('/api/questions', json, forward(options.apiUrl, '/visitor/questions', 180_000));
  app.post('/api/messages', json, forward(options.apiUrl, '/visitor/messages', 10_000));
  app.post('/api/replies/:id/rating', json, (req, res, next) => {
    const id = req.params.id;
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) {
      res.status(404).end();
      return;
    }
    forward(options.apiUrl, `/visitor/replies/${id}/rating`, 10_000)(req, res).catch(next);
  });

  app.use((_req, res) => {
    res.status(404).end();
  });
  app.use((error: unknown, _req: Request, res: Response, _next: unknown) => {
    const status = (error as { status?: unknown }).status;
    const isCallers = typeof status === 'number' && status >= 400 && status < 500;
    if (!isCallers) console.error('request failed:', error instanceof Error ? error.name : 'error');
    res.status(isCallers ? status : 502).json({ error: 'unavailable' });
  });
  return app;
}

/** The origins are checked again here, because they become part of a security header. */
async function sitesOf(apiUrl: string, key: string): Promise<string[]> {
  const url = new URL('/visitor/sites', apiUrl);
  url.searchParams.set('key', key);
  const reply = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5_000) });
  if (!reply.ok) throw new Error('API error');
  const { sites } = (await reply.json()) as { sites: string[] };
  return sites.filter((site) => /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/.test(site));
}

/** Tells the owner about a copied script tag. The visitor does not wait for it. */
function report(apiUrl: string, body: object, req: Request): void {
  fetch(new URL('/visitor/blocked', apiUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-visitor-address': addressOf(req) },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  }).catch(() => {
    console.error('a blocked website could not be reported');
  });
}

const addressOf = (req: Request) => req.ip?.replace(/^::ffff:/, '') ?? '';

const forward =
  (apiUrl: string, target: string, timeoutMs: number) =>
  async (req: Request, res: Response): Promise<void> => {
    // Browsers set this header themselves. Only our own chat page may use these addresses.
    if (req.get('sec-fetch-site') !== 'same-origin' || !Buffer.isBuffer(req.body)) {
      res.status(403).json({ error: 'not_allowed_here' });
      return;
    }
    const reply = await fetch(new URL(target, apiUrl), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-visitor-address': addressOf(req),
        authorization: req.get('authorization') ?? '',
      },
      body: new Uint8Array(req.body),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    res.status(reply.status).set('Cache-Control', 'no-store');
    res.json(await reply.json());
  };
