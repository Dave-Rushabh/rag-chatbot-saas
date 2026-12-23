import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startSignedIn } from './start-signed-in';

/** The dashboard in a real Chrome. The sign-in and the API are stand-ins with sample data. */
const ATTACK = '<img src=x onerror="window.hacked=1">';
const ID = (end: number) => `00000000-0000-4000-8000-00000000000${end}`;
const PLANS = [
  { id: 'starter', name: 'Starter', credits: 1000, pricePaise: 99900, validDays: 30 },
  { id: 'growth', name: 'Growth', credits: 5000, pricePaise: 399900, validDays: 30 },
  { id: 'business', name: 'Business', credits: 20000, pricePaise: 1499900, validDays: 30 },
];
const REPLIES: Record<string, object> = {
  'GET /v1/me': { id: ID(0), createdAt: '', credits: 87, approved: true, model: 'fake' },
  'GET /v1/credits': {
    available: 87,
    usedToday: 6,
    usedThisMonth: 13,
    daysLeft: 14,
    warnings: ['expiring'],
    batches: [{ source: 'free', credits: 100, remaining: 87, expiresAt: '2027-01-03T00:00:00Z' }],
    payments: [],
    plans: PLANS,
    provider: 'fake',
  },
  'GET /v1/documents': {
    documents: [
      { id: ID(1), title: 'Handbook', status: 'ready', failure: null, pageCount: 4 },
      { id: ID(2), title: 'Winter offers', status: 'processing', failure: null, pageCount: null },
      { id: ID(3), title: 'Old price list', status: 'failed', failure: 'no_text', pageCount: null },
    ],
  },
  'GET /v1/inbox': {
    unanswered: [
      {
        id: ID(4),
        question: `Do you repair tandems? ${ATTACK}`,
        answer: null,
        language: 'en',
        originalQuestion: null,
      },
    ],
    unhelpful: [
      {
        id: ID(5),
        question: 'What does one day cost?',
        answer: '900 rupees a day.',
        language: 'ar',
        originalQuestion: 'كم تكلفة يوم واحد؟',
      },
    ],
    messages: [{ id: ID(6), email: 'visitor@example.com', message: 'Do you have this in blue?' }],
    ownAnswers: [],
    blocked: [
      { id: ID(7), origin: 'https://copy.example', tries: 12, lastSeen: '2026-12-20T08:35:00Z' },
    ],
  },
  'GET /v1/widget': {
    bot: {
      name: 'Lantern helper',
      color: '#1f5fa8',
      greeting: 'Hello!',
      tone: 'friendly',
      dailyReplies: 200,
      languages: ['ar', 'es'],
      hasLogo: false,
    },
    sites: [
      {
        id: ID(8),
        origin: 'https://bluelantern.example',
        verified: true,
        proof: { file: '', record: '', value: '' },
      },
    ],
    keys: [{ id: ID(9), publicKey: `pub_${'a'.repeat(32)}` }],
  },
  'POST /v1/questions': {
    answer: 'Delivery inside Ahmedabad costs 150 rupees.',
    searchedFor: 'How much is delivery?',
    english: {
      question: 'How much is delivery?',
      answer: 'Delivery inside Ahmedabad costs 150 rupees.',
    },
    sources: [{ title: 'Handbook', page: 2, text: 'Delivery inside Ahmedabad: 150 rupees.' }],
  },
};

let server: Awaited<ReturnType<typeof startSignedIn>>;
let browser: Browser;
beforeAll(async () => {
  server = await startSignedIn(3190, ({ method, url }) => {
    const body = REPLIES[`${method} ${url}`];
    return body ? { status: 200, body } : { status: 404, body: { error: 'not_found' } };
  });
  browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
});
afterAll(async () => {
  await (browser as Browser | undefined)?.close();
  server.stop();
});

async function open(path: string, width = 390): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width, height: 844 } });
  await context.addCookies(
    Object.entries(await server.cookies()).map(([name, value]) => ({
      name,
      value,
      url: server.url,
    })),
  );
  const page = await context.newPage();
  // Clerk's own script and forms come from Clerk's website, which tests do not use.
  await page.route(
    (url) => url.origin !== server.url,
    (route) => route.abort(),
  );
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(server.url + path);
  return { page, errors };
}
/** Set SAVE_SCREENSHOTS to a folder to look at the pages. */
async function look(page: Page, name: string) {
  const folder = process.env['SAVE_SCREENSHOTS'];
  if (folder) await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
  const width = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  expect(width[0], `${name} is too wide`).toBeLessThanOrEqual(width[1] ?? 0);
}
const ownErrors = (errors: string[]) => errors.filter((text) => /content security/i.test(text));

test.each([360, 1280])('the public page fits a screen of %i pixels', async (width) => {
  const { page, errors } = await open('/', width);
  await page.getByRole('heading', { name: 'Your website talks back' }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() => document.fonts.check('800 20px "Bricolage Grotesque Variable"')),
  ).toBe(true);
  await look(page, `start-${width}`);
  expect(errors).toEqual([]); // the strict policy blocks nothing that the page needs
  await page.context().close();
});

test.each([360, 1280])('every tab opens and fits a screen of %i pixels', async (width) => {
  const { page, errors } = await open('/dashboard', width);
  await page.getByText('question without an answer').waitFor();
  await page.getByText('87 of 100 credits left').waitFor();
  await look(page, `home-${width}`);
  if (width > 1000) {
    // On a wide screen the content is centred in the space next to the tabs.
    const [tabs, panel] = await Promise.all(
      ['.tabs', '.panel'].map((name) => page.locator(name).boundingBox()),
    );
    const left = (panel?.x ?? 0) - ((tabs?.x ?? 0) + (tabs?.width ?? 0));
    const right = width - ((panel?.x ?? 0) + (panel?.width ?? 0));
    expect(Math.abs(left - right)).toBeLessThan(4);
  }

  const tabs = page.getByRole('navigation', { name: 'Main' });
  for (const [tab, title, text] of [
    ['Files', 'Files', 'No text was found'],
    ['Ask', 'Try your bot', 'Test mode'],
    ['Inbox', 'Inbox', 'https://copy.example'],
    ['Website', 'Your website', 'https://bluelantern.example'],
  ] as const) {
    await tabs.getByRole('link', { name: tab, exact: true }).click();
    await page.getByRole('heading', { level: 1, name: title }).waitFor();
    await page.getByText(text).first().waitFor();
    expect(await tabs.locator('[aria-current]').innerText()).toBe(tab);
    await look(page, `${tab.toLowerCase()}-${width}`);
  }
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false);
  expect(ownErrors(errors)).toEqual([]);

  await page.goBack();
  await page.getByRole('heading', { level: 1, name: 'Inbox' }).waitFor();
  await page.goto(`${server.url}/dashboard#credits`);
  await page.getByRole('button', { name: 'Buy Starter' }).waitFor();
  await look(page, `credits-${width}`);
  await page.context().close();
});

test('an answer that stayed in English says so', async () => {
  const { page } = await open('/dashboard#ask');
  await page.getByLabel('Language').selectOption('hi');
  await page.getByLabel('Question').fill('डिलीवरी कितने की है?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await page.getByText('translation was not reliable').waitFor();
  await page.context().close();
});

test.each([390, 1280])('the chat preview changes before saving, at %i pixels', async (width) => {
  const { page, errors } = await open('/dashboard#website', width);
  const preview = page.getByRole('figure', { name: 'Preview of your chat window' });
  await preview.getByText('Lantern helper').waitFor();
  await page.getByLabel('Name', { exact: true }).fill('Ask Lantern');
  await page.getByLabel('First message').fill('Namaste! How can I help?');
  await preview.getByText('Ask Lantern').waitFor();
  await preview.getByText('Namaste! How can I help?').waitFor();
  await page.locator('input[name="color"]').fill('#aa2244');
  await page.locator('input[name="color"]').dispatchEvent('input', { bubbles: true });
  const bar = preview.locator('.bar');
  await expect
    .poll(() => bar.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe('rgb(170, 34, 68)');
  if (width > 1000) {
    // Side by side: the preview is to the right of the form.
    const [form, shown] = await Promise.all([
      page.getByLabel('First message').boundingBox(),
      preview.boundingBox(),
    ]);
    expect(shown?.x ?? 0).toBeGreaterThan((form?.x ?? 0) + (form?.width ?? 0));
  }
  await look(page, `preview-${width}`);
  await preview.getByLabel('Preview language').selectOption('ar');
  expect(await preview.locator('.window').getAttribute('dir')).toBe('rtl');
  await preview.getByText('مرحبًا! اسألني سؤالًا.').waitFor();
  await look(page, `preview-arabic-${width}`);
  expect(ownErrors(errors)).toEqual([]);
  await page.context().close();
});

test('the chat is still there after a look at another tab', async () => {
  const { page } = await open('/dashboard#ask');
  await page.getByLabel('Question').fill('How much is delivery?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await page.getByText('costs 150 rupees.').waitFor();
  expect(await page.getByText('translation was not reliable').count()).toBe(0); // English
  await look(page, 'ask-answer');
  const tabs = page.getByRole('navigation', { name: 'Main' });
  await tabs.getByRole('link', { name: 'Files', exact: true }).click();
  await page.getByText('Winter offers').waitFor();
  expect(await page.getByText('costs 150 rupees.').isVisible()).toBe(false);
  await tabs.getByRole('link', { name: 'Ask', exact: true }).click();
  await page.getByText('costs 150 rupees.').waitFor();
  await page.context().close();
});
