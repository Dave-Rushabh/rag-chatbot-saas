import {
  createLogger,
  FakeChatModel,
  FakeEmbedder,
  LocalFileStore,
  PgVectorStore,
  withOwner,
  type DocumentJob,
} from '@rag/shared';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createApp, type AppOptions } from '../../api/src/app.js';
import { grantFreeCredits } from '../../api/src/credits.js';
import { readInbox } from '../../api/src/inbox.js';
import { FakePayments } from '../../api/src/payments.js';
import { addDocument } from '../../api/src/documents.js';
import { addKey, addSite, readWidget, saveBot, verifySite } from '../../api/src/widget-settings.js';
import { processDocument } from '../../worker/src/process-document.js';
import { createTestDatabase } from '../../../packages/shared/test/database.js';
import { makePdf } from '../../../packages/shared/test/pdf.js';
import { createWidgetServer } from '../dist/server/app.js';
import current from '../releases/current.json';

/**
 * The whole way in a real Chrome: a customer's website, the widget server, the API and the
 * database. Only the model is a fake one. Each part runs on its own origin.
 */
process.env['LOG_LEVEL'] = 'silent';
const OWNER = 'user_shop';
const COMPETITOR = 'user_competitor';
const ATTACK = '<img src=x onerror="window.hacked=1">';

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let folder: string;
let browser: Browser;
let customerOrigin: string;
let competitorOrigin: string;
let widgetOrigin: string;
let key = '';
let pageKey = '';
let competitorKey = '';
let changeFile = false;
const servers: Server[] = [];

const listen = async (server: Server, host: string) => {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://${host}:${(server.address() as AddressInfo).port}`;
};

beforeAll(async () => {
  db = await createTestDatabase();
  folder = await mkdtemp(join(tmpdir(), 'widget-browser-'));

  const scriptTag = () =>
    `<script src="${widgetOrigin}/widget/${current.version}/loader.js"
      integrity="${current.integrity}" crossorigin="anonymous" data-bot="${pageKey}" defer></script>`;
  const customer = createServer((req, res) => {
    if (req.url === '/inside') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(`<!doctype html><title>Inside</title><body><iframe src="/"></iframe></body>`);
      return;
    }
    // The strict policy of a careful customer: they allow our origin, twice.
    const policy = `default-src 'none'; script-src ${widgetOrigin}; frame-src ${widgetOrigin}`;
    res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': policy });
    res.end(`<!doctype html><title>Customer shop</title><body><p>Shop</p>
      ${scriptTag()}
      </body>`);
  });
  customerOrigin = await listen(customer, 'localhost');

  // Another seller, with a verified website of their own. "/" has the copied script tag, and
  // "/framed" shows the whole website of the first seller.
  const competitor = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    const body = req.url === '/framed' ? `<iframe src="${customerOrigin}"></iframe>` : scriptTag();
    res.end(`<!doctype html><title>Competitor</title><body>${body}</body>`);
  });
  competitorOrigin = await listen(competitor, 'localhost');

  const jobs: DocumentJob[] = [];
  const options: AppOptions = {
    pool: db.pool,
    pingRedis: () => Promise.resolve(),
    auth: {
      issuer: '',
      allowedOrigins: [],
      approvedEmails: [],
      keys: () => Promise.reject(new Error()),
    },
    log: createLogger('test'),
    limit: () => Promise.resolve(true),
    files: new LocalFileStore(folder),
    queue: { add: (job) => Promise.resolve(void jobs.push(job)) },
    store: new PgVectorStore(db.pool),
    model: new FakeChatModel(),
    embedder: new FakeEmbedder(),
    payments: new FakePayments(),
    devSites: [customerOrigin, competitorOrigin],
    tokenSecret: new Uint8Array(32).fill(7),
  };
  const apiUrl = await listen(createServer(createApp(options)), '127.0.0.1');
  const widget = createWidgetServer({ apiUrl, trustedProxies: 0, disabledVersions: [] });
  const server = createServer((req, res) => {
    if (changeFile && req.url?.startsWith('/widget/')) {
      res.writeHead(200, { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' });
      res.end('window.stolen = document.cookie;');
    } else widget(req, res);
  });
  widgetOrigin = await listen(server, '127.0.0.1');

  const data = makePdf([[`Delivery to Surat costs 600 rupees. ${ATTACK}`]]);
  await addDocument(options, OWNER, { title: `Prices ${ATTACK}`, data });
  for (const job of jobs) await processDocument(options, job);
  await withOwner(db.pool, OWNER, grantFreeCredits);
  await addSite(options, OWNER, customerOrigin);
  await addKey(db.pool, OWNER);
  await saveBot(db.pool, OWNER, {
    name: `Shop bot ${ATTACK}`,
    color: '#ffd400',
    greeting: `Hi ${ATTACK}`,
    tone: 'friendly',
    dailyReplies: 99,
    languages: ['ar', 'es'],
  });
  const { sites, keys } = await readWidget(db.pool, OWNER);
  await verifySite(options, OWNER, sites[0]?.id ?? '');
  key = (keys[0] as { publicKey: string }).publicKey;

  await addSite(options, COMPETITOR, competitorOrigin);
  await addKey(db.pool, COMPETITOR);
  const other = await readWidget(db.pool, COMPETITOR);
  await verifySite(options, COMPETITOR, other.sites[0]?.id ?? '');
  competitorKey = (other.keys[0] as { publicKey: string }).publicKey;
  browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
});
afterAll(async () => {
  await (browser as Browser | undefined)?.close();
  for (const server of servers) server.close();
  await db.drop();
  await rm(folder, { recursive: true });
});
beforeEach(() => {
  changeFile = false;
  pageKey = key;
});

async function open(): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
  const errors: string[] = [];
  page.on('console', (message) => errors.push(message.text()));
  await page.goto(customerOrigin);
  return { page, errors };
}
const chatOn = (page: Page) => page.frameLocator('iframe[title="Chat"]');

test('a visitor opens the chat, asks and gets an answer with its source', async () => {
  const { page, errors } = await open();
  const chat = chatOn(page);
  await chat.getByRole('button', { name: 'Open chat' }).click();
  await chat.getByLabel('Your question').fill('What does delivery to Surat cost?');
  await chat.getByRole('button', { name: 'Send' }).click();
  await chat.getByText(/Delivery to Surat costs 600 rupees/).waitFor();
  await chat.getByText(/Source: Prices .*page 1/).waitFor();
  const save = process.env['SAVE_SCREENSHOT'];
  if (save) await page.screenshot({ path: save });

  // HTML in the bot's name, greeting, document name and document text stays plain text.
  const frame = page.frames().find((item) => item.url().startsWith(widgetOrigin));
  expect(await frame?.locator('#log img').count()).toBe(0);
  expect(await frame?.evaluate(() => 'hacked' in window)).toBe(false);
  // The chat cannot read the customer's page, and keeps nothing in the browser.
  expect(
    await frame?.evaluate(() => {
      try {
        return window.parent.document.title;
      } catch {
        return 'separated';
      }
    }),
  ).toBe('separated');
  expect(await frame?.evaluate(() => document.cookie + String(localStorage.length))).toBe('0');
  expect(errors).toEqual([]);

  await page.keyboard.press('Escape');
  await chat.getByRole('button', { name: 'Open chat' }).waitFor();
  const box = await page.locator('iframe').boundingBox();
  expect([box?.width, box?.height]).toEqual([64, 64]);
  await page.close();
});

test('a visitor changes to Arabic: right to left, with checked translations', async () => {
  const { page, errors } = await open();
  const chat = chatOn(page);
  await chat.getByRole('button', { name: 'Open chat' }).click();
  await chat.getByRole('combobox', { name: 'Language' }).waitFor();
  const menu = chat.locator('#language'); // its name changes with the language
  expect(await menu.locator('option').allInnerTexts()).toEqual(['English', 'العربية', 'Español']);
  await menu.selectOption('ar');
  expect(await chat.locator('html').getAttribute('dir')).toBe('rtl');
  await chat.getByText('مرحبًا! اسألني سؤالًا.').waitFor();
  await chat.getByLabel('سؤالك').fill('[ar] What does delivery to Surat cost?');
  await chat.getByRole('button', { name: 'إرسال', exact: true }).click();
  await chat.getByText(/\[ar\] Delivery to Surat costs 600 rupees/).waitFor();
  await chat.getByText(/المصدر: Prices .*صفحة 1/).waitFor();
  // The button to send is on the left, and the visitor's own words are on the left too.
  const left = async (name: string) => (await chat.locator(name).boundingBox())?.x ?? 0;
  expect(await left('#send')).toBeLessThan(await left('#question'));
  expect(await left('#log .visitor')).toBeLessThan(await left('#log .source'));
  const save = process.env['SAVE_SCREENSHOT'];
  if (save) await page.screenshot({ path: save.replace('.png', '-arabic.png') });

  await menu.selectOption('en');
  expect(await chat.locator('html').getAttribute('dir')).toBe('ltr');
  await chat.getByLabel('Your question').waitFor();
  expect(errors).toEqual([]);
  await page.close();
});

test('a visitor rates an answer, and leaves a message when there are no credits', async () => {
  const { page } = await open();
  const chat = chatOn(page);
  await chat.getByRole('button', { name: 'Open chat' }).click();
  const ask = async () => {
    await chat.getByLabel('Your question').fill('What does delivery to Surat cost?');
    await chat.getByRole('button', { name: 'Send' }).click();
  };
  await ask();
  await chat.getByRole('button', { name: 'This did not help' }).click();
  await chat.getByText('Thank you, the owner will see this').waitFor();

  const admin = new pg.Client({ connectionString: db.migrationUrl });
  await admin.connect();
  await admin.query('UPDATE credit_batches SET remaining = 0');
  await ask();
  await chat.getByLabel('Your email address').fill('visitor@example.com');
  await chat.getByLabel('Your message').fill('Please call me');
  const save = process.env['SAVE_SCREENSHOT'];
  if (save) await page.screenshot({ path: save.replace('.png', '-contact.png') });
  await chat.getByRole('button', { name: 'Send message' }).click();
  await chat.getByText('Your message was sent').waitFor();
  await admin.query('UPDATE credit_batches SET remaining = credits');
  await admin.end();

  const inbox = await readInbox(db.pool, OWNER);
  expect(inbox.unhelpful).toMatchObject([{ question: 'What does delivery to Surat cost?' }]);
  expect(inbox.messages).toMatchObject([
    { email: 'visitor@example.com', message: 'Please call me' },
  ]);
  await page.close();
});

test('the chat stays away when the key is unknown or cancelled', async () => {
  pageKey = `pub_${'x'.repeat(32)}`;
  const { page } = await open();
  await page.waitForTimeout(500);
  expect(await page.locator('iframe').evaluate((frame) => frame.style.visibility)).toBe('hidden');
  await page.close();
});

test('the browser refuses to show the chat on a website that is not verified', async () => {
  const { page, errors } = await open();
  await withOwner(db.pool, OWNER, (client) =>
    client.query("UPDATE allowed_sites SET status = 'revoked'"),
  );
  await page.goto(customerOrigin);
  await page.waitForTimeout(500);
  expect(await page.locator('iframe').evaluate((frame) => frame.style.visibility)).toBe('hidden');
  expect(errors.join('\n')).toMatch(/frame-ancestors|403/);
  await withOwner(db.pool, OWNER, (client) =>
    client.query("UPDATE allowed_sites SET status = 'verified'"),
  );
  await page.close();
});

/** Opens an address, waits for the chat's iframe, and tells whether the chat became visible. */
async function chatAppears(address: string): Promise<boolean> {
  const page = await browser.newPage();
  const answered = page.waitForResponse((reply) => reply.url().includes('/frame?'));
  await page.goto(address);
  await answered;
  await page.waitForTimeout(700);
  const states = await Promise.all(
    page
      .frames()
      .filter((frame) => !frame.url().startsWith(widgetOrigin))
      .map((frame) =>
        frame
          .evaluate(
            () => document.querySelector<HTMLElement>('iframe[title="Chat"]')?.style.visibility,
          )
          .catch(() => undefined),
      ),
  );
  expect(states.filter(Boolean)).toHaveLength(1); // the loader did run
  await page.close();
  return states.includes('visible');
}

test('another seller cannot use a copied script tag, also not on their own verified website', async () => {
  expect(await chatAppears(`${competitorOrigin}/`)).toBe(false);
  expect((await readInbox(db.pool, OWNER)).blocked).toMatchObject([
    { origin: competitorOrigin, tries: 1 },
  ]);
  pageKey = competitorKey; // with their own key, the same page works
  expect(await chatAppears(`${competitorOrigin}/`)).toBe(true);
});

test('the chat does not appear when the website is inside an iframe', async () => {
  expect(await chatAppears(`${customerOrigin}/`)).toBe(true);
  expect(await chatAppears(`${competitorOrigin}/framed`)).toBe(false);
  expect(await chatAppears(`${customerOrigin}/inside`)).toBe(false);
});

test('messages from the customer page itself are ignored', async () => {
  const { page } = await open();
  await chatOn(page).getByRole('button', { name: 'Open chat' }).waitFor();
  await page.evaluate(() => {
    window.postMessage({ v: 1, type: 'resize', width: 400, height: 700 }, '*');
  });
  await page.waitForTimeout(200);
  expect((await page.locator('iframe').boundingBox())?.height).toBe(64);
  await page.close();
});

test('the browser blocks a widget file that was changed', async () => {
  changeFile = true;
  const { page, errors } = await open();
  await page.waitForTimeout(300);
  expect(await page.locator('iframe').count()).toBe(0);
  expect(await page.evaluate(() => 'stolen' in window)).toBe(false);
  expect(errors.join('\n')).toMatch(/integrity/i);
  await page.close();
});
