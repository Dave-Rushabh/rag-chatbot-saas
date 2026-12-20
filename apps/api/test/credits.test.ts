import {
  createLogger,
  FakeChatModel,
  FakeEmbedder,
  LocalFileStore,
  PgVectorStore,
  withOwner,
  withOwnerId,
  type DocumentJob,
} from '@rag/shared';
import type { JWTPayload } from 'jose';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createTestDatabase } from '../../../packages/shared/test/database.js';
import { makePdf } from '../../../packages/shared/test/pdf.js';
import { processDocument } from '../../worker/src/process-document.js';
import { createApp, type AppOptions } from '../src/app.js';
import { warningsFor } from '../src/credits.js';
import { FakePayments, RazorpayPayments } from '../src/payments.js';
import { createSignInStub } from './sign-in-stub.js';

process.env['LOG_LEVEL'] = 'silent';

const SITE = 'http://localhost:3003';
const WEBHOOK_SECRET = 'a secret only for this test';
let db: Awaited<ReturnType<typeof createTestDatabase>>;
let stub: Awaited<ReturnType<typeof createSignInStub>>;
let admin: pg.Client;
let folder: string;
let options: AppOptions;
let app: ReturnType<typeof createApp>;
const jobs: DocumentJob[] = [];

beforeAll(async () => {
  db = await createTestDatabase();
  stub = await createSignInStub();
  admin = new pg.Client({ connectionString: db.migrationUrl });
  await admin.connect();
  folder = await mkdtemp(join(tmpdir(), 'credits-'));
  options = {
    pool: db.pool,
    pingRedis: () => Promise.resolve(),
    auth: stub.auth,
    log: createLogger('test'),
    limit: () => Promise.resolve(true),
    files: new LocalFileStore(folder),
    queue: { add: (job) => Promise.resolve(void jobs.push(job)) },
    store: new PgVectorStore(db.pool),
    model: new FakeChatModel(),
    embedder: new FakeEmbedder(),
    payments: new FakePayments(),
    devSites: [SITE],
    tokenSecret: new Uint8Array(32).fill(7),
  };
  app = createApp(options);
});
afterAll(async () => {
  await admin.end();
  await db.drop();
  await rm(folder, { recursive: true });
});

type Method = 'get' | 'post' | 'delete';
async function owner(
  claims: JWTPayload,
  method: Method,
  path: string,
  body?: object,
  target = app,
) {
  const call = request(target)[method](`/v1${path}`);
  void call.set('Authorization', `Bearer ${await stub.token(claims)}`);
  return body ? call.send(body) : call;
}
const visitor = (token: string, path: string, body: object, target = app) =>
  request(target).post(`/visitor/${path}`).set('Authorization', `Bearer ${token}`).send(body);

interface Credits {
  available: number;
  usedToday: number;
  daysLeft: number | null;
  warnings: string[];
  batches: { remaining: number; source: string }[];
  payments: { plan: string }[];
}
const creditsOf = async (claims: JWTPayload) =>
  (await owner(claims, 'get', '/credits')).body as Credits;

/** An owner with free credits, a document, and a visitor who has opened the chat. */
async function makeShop() {
  const claims = { sub: `user_${randomUUID()}` };
  const { id: ownerId } = (await owner(claims, 'get', '/me')).body as { id: string };
  await owner(claims, 'post', '/widget/sites', { origin: SITE });
  await owner(claims, 'post', '/widget/keys');
  const widget = (await owner(claims, 'get', '/widget')).body as {
    sites: { id: string }[];
    keys: { publicKey: string }[];
  };
  await owner(claims, 'post', `/widget/sites/${widget.sites[0]?.id ?? ''}/verify`);
  await request(app)
    .post('/v1/documents')
    .set('Authorization', `Bearer ${await stub.token(claims)}`)
    .set('Content-Type', 'application/pdf')
    .send(Buffer.from(makePdf([['Delivery to Surat costs 600 rupees.']])));
  for (const job of jobs.splice(0)) await processDocument(options, job);
  const start = async () =>
    (
      (
        await request(app)
          .post('/visitor/sessions')
          .send({ key: widget.keys[0]?.publicKey, site: SITE })
      ).body as { token: string }
    ).token;
  return { claims, ownerId, start, token: await start() };
}
const KNOWN = { question: 'What does delivery to Surat cost?' };
const UNKNOWN = { question: 'Do elephants fly?' };
const setCredits = (ownerId: string, remaining: number) =>
  admin.query('UPDATE credit_batches SET remaining = $2 WHERE owner_id = $1', [ownerId, remaining]);
/** The balance must always be what the history adds up to. */
const historyMatches = async (ownerId: string) => {
  const { rows } = await admin.query<{ history: number; balance: number }>(
    `SELECT (SELECT sum(amount)::int FROM credit_ledger WHERE owner_id = $1) AS history,
            (SELECT sum(remaining)::int FROM credit_batches WHERE owner_id = $1) AS balance`,
    [ownerId],
  );
  expect(rows[0]?.history).toBe(rows[0]?.balance);
};

test('free credits are given once, and only to approved owners', async () => {
  const claims = { sub: 'user_free' };
  await Promise.all([1, 2, 3].map(() => owner(claims, 'get', '/me')));
  expect(await creditsOf(claims)).toMatchObject({ available: 100, usedToday: 0, daysLeft: null });
  const stranger = { sub: 'user_stranger', email: 'stranger@example.com' };
  await owner(stranger, 'get', '/me');
  expect((await creditsOf(stranger)).available).toBe(0);
});

test('an answer costs one credit, and "I don\'t know" costs nothing', async () => {
  const shop = await makeShop();
  expect((await visitor(shop.token, 'questions', KNOWN)).body).toMatchObject({
    answer: 'Delivery to Surat costs 600 rupees.',
  });
  expect((await creditsOf(shop.claims)).available).toBe(99);
  expect((await visitor(shop.token, 'questions', UNKNOWN)).body).toMatchObject({ answer: null });
  expect(await creditsOf(shop.claims)).toMatchObject({ available: 99, usedToday: 1 });
  // The owner's own test questions are free.
  await owner(shop.claims, 'post', '/questions', KNOWN);
  expect((await creditsOf(shop.claims)).available).toBe(99);
  await historyMatches(shop.ownerId);
});

test('a failed reply gives the credit back', async () => {
  const shop = await makeShop();
  const broken = createApp({
    ...options,
    model: {
      name: 'broken',
      rewrite: (question) => Promise.resolve(question),
      translate: () => Promise.resolve(null),
      reply: () => Promise.reject(new Error('model stopped')),
    },
  });
  expect((await visitor(shop.token, 'questions', KNOWN, broken)).status).toBe(500);
  expect((await creditsOf(shop.claims)).available).toBe(100);
  await historyMatches(shop.ownerId);
});

test('many replies at once never use more credits than there are', async () => {
  const shop = await makeShop();
  await setCredits(shop.ownerId, 3);
  const replies = await Promise.all(
    Array.from({ length: 10 }, () => visitor(shop.token, 'questions', KNOWN)),
  );
  expect(replies.filter(({ status }) => status === 200)).toHaveLength(3);
  const refused = replies.filter(({ status }) => status === 402);
  expect(refused).toHaveLength(7);
  expect(refused[0]?.body).toEqual({ error: 'no_credits' });
  expect((await creditsOf(shop.claims)).available).toBe(0);
});

test('the credits that expire first are used first, and expired ones never', async () => {
  const shop = await makeShop();
  const { rows } = await admin.query<{ id: string }>(
    `INSERT INTO credit_batches (owner_id, source, credits, remaining, expires_at)
     VALUES ($1, 'purchase', 5, 5, now() + interval '1 day'),
            ($1, 'purchase', 7, 7, now() - interval '1 minute') RETURNING id`,
    [shop.ownerId],
  );
  await visitor(shop.token, 'questions', KNOWN);
  const left = await admin.query<{ remaining: number }>(
    'SELECT remaining FROM credit_batches WHERE id = ANY($1) ORDER BY credits',
    [rows.map(({ id }) => id)],
  );
  expect(left.rows).toEqual([{ remaining: 4 }, { remaining: 7 }]);
  expect((await creditsOf(shop.claims)).available).toBe(104);
});

test('a credit that a crash left behind comes back, and is settled only once', async () => {
  const shop = await makeShop();
  const [lost, fresh] = [randomUUID(), randomUUID()];
  const call = (sql: string, values: unknown[]) =>
    withOwnerId(db.pool, shop.ownerId, async (client) =>
      Object.values((await client.query<Record<string, boolean>>(sql, values)).rows[0] ?? {}),
    );
  await call('SELECT reserve_credit($1)', [lost]);
  await call('SELECT reserve_credit($1)', [fresh]);
  expect((await creditsOf(shop.claims)).available).toBe(98);
  await admin.query(
    "UPDATE credit_ledger SET created_at = now() - interval '11 minutes' WHERE idempotency_key = $1",
    [`${lost}:reserve`],
  );
  await visitor(shop.token, 'questions', UNKNOWN);
  expect((await creditsOf(shop.claims)).available).toBe(99); // only the old one came back
  expect(await call('SELECT settle_credit($1, true)', [lost])).toEqual([false]);
  expect(await call('SELECT settle_credit($1, false)', [fresh])).toEqual([true]);
  expect(await call('SELECT settle_credit($1, false)', [fresh])).toEqual([false]);
  expect((await creditsOf(shop.claims)).available).toBe(100);
  await historyMatches(shop.ownerId);
});

test('buying with the fake provider adds the credits once', async () => {
  const claims = { sub: 'user_buyer' };
  await owner(claims, 'get', '/me');
  const started = await owner(claims, 'post', '/payments', { plan: 'starter' });
  const { paymentId, url } = started.body as { paymentId: string; url: null };
  expect(url).toBeNull();
  expect((await creditsOf(claims)).available).toBe(100); // nothing before it is paid
  for (let i = 0; i < 2; i += 1) {
    expect((await owner(claims, 'post', `/payments/${paymentId}/pay-fake`)).status).toBe(204);
  }
  const credits = await creditsOf(claims);
  expect(credits.available).toBe(1100);
  expect(credits.payments).toMatchObject([{ plan: 'Starter' }]);

  for (const plan of ['free', 'x', "starter' --"]) {
    expect((await owner(claims, 'post', '/payments', { plan })).body).toEqual({
      error: 'bad_plan',
    });
  }
  const cheap = await owner(claims, 'post', '/payments', { plan: 'starter', pricePaise: 1 });
  expect(cheap.status).toBe(400);
  const old = await owner({ ...claims, fva: [11, 11] }, 'post', '/payments', { plan: 'starter' });
  expect(old.body).toEqual({ error: 'verify_again' });
});

/** A small stand-in for Razorpay's API. The real service was not used. */
async function withRazorpay(
  work: (shop: ReturnType<typeof createApp>, orders: object[]) => Promise<void>,
) {
  const orders: object[] = [];
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      orders.push({
        url: req.url,
        login: req.headers.authorization,
        ...(JSON.parse(body) as object),
      });
      res.end(
        JSON.stringify({ id: `plink_${orders.length}`, short_url: 'https://rzp.io/rzp/test' }),
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const payments = new RazorpayPayments(
    { id: 'rzp_test_1', secret: 'x', webhookSecret: WEBHOOK_SECRET },
    'http://localhost:3000/dashboard',
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  );
  try {
    await work(createApp({ ...options, payments }), orders);
  } finally {
    server.close();
  }
}
const paidMessage = (id: string, amount: number, changes: object = {}) => ({
  event: 'payment_link.paid',
  payload: {
    payment_link: {
      entity: { id, amount_paid: amount, currency: 'INR', status: 'paid', ...changes },
    },
  },
});
const razorpaySends = (
  target: ReturnType<typeof createApp>,
  message: object,
  { id = 'event_1', secret = WEBHOOK_SECRET } = {},
) => {
  const body = JSON.stringify(message);
  return request(target)
    .post('/webhooks/razorpay')
    .set({
      'content-type': 'application/json',
      'x-razorpay-event-id': id,
      'x-razorpay-signature': createHmac('sha256', secret).update(body).digest('hex'),
    })
    .send(body);
};

test('Razorpay: only a signed message with the right amount gives credits, and only once', async () => {
  await withRazorpay(async (target, orders) => {
    const claims = { sub: 'user_razorpay' };
    await owner(claims, 'get', '/me');
    const started = await owner(claims, 'post', '/payments', { plan: 'starter' }, target);
    expect((started.body as { url: string }).url).toBe('https://rzp.io/rzp/test');
    expect(orders).toMatchObject([
      { url: '/v1/payment_links', amount: 99900, currency: 'INR', accept_partial: false },
    ]);
    const { paymentId } = started.body as { paymentId: string };
    // The shortcut of the fake provider does not exist here.
    expect(
      (await owner(claims, 'post', `/payments/${paymentId}/pay-fake`, undefined, target)).status,
    ).toBe(404);

    const good = paidMessage('plink_1', 99900);
    expect((await razorpaySends(target, good, { secret: 'a wrong secret' })).status).toBe(401);
    expect((await request(target).post('/webhooks/razorpay').send(good)).status).toBe(401);
    await razorpaySends(target, paidMessage('plink_1', 100), { id: 'event_low' });
    await razorpaySends(target, paidMessage('plink_other', 99900), { id: 'event_other' });
    await razorpaySends(target, paidMessage('plink_1', 99900, { status: 'partially_paid' }));
    await razorpaySends(target, paidMessage('plink_1', 99900, { currency: 'IDR' }));
    expect((await creditsOf(claims)).available).toBe(100);

    const sent = await Promise.all([1, 2, 3].map(() => razorpaySends(target, good)));
    expect(sent.map(({ status }) => status)).toEqual([204, 204, 204]);
    await razorpaySends(target, good, { id: 'event_2' }); // another message, same payment
    expect((await creditsOf(claims)).available).toBe(1100);
  });
});

test('live Razorpay keys are refused, and the fake provider has no webhook address', async () => {
  const keys = { id: 'rzp_live_1', secret: 'x', webhookSecret: 'x' };
  expect(() => new RazorpayPayments(keys, 'http://localhost')).toThrow(/test keys/);
  expect((await razorpaySends(app, paidMessage('plink_1', 1))).status).toBe(404);
});

interface Inbox {
  unanswered: { id: string; question: string }[];
  unhelpful: { id: string; question: string }[];
  messages: { id: string; email: string }[];
  ownAnswers: { id: string }[];
}
const inboxOf = async (claims: JWTPayload) => (await owner(claims, 'get', '/inbox')).body as Inbox;

test('the owner answers an open question, and the bot uses that answer next time', async () => {
  const shop = await makeShop();
  await visitor(shop.token, 'questions', { question: 'Do you repair tandems?' });
  const before = await inboxOf(shop.claims);
  expect(before.unanswered).toMatchObject([{ question: 'Do you repair tandems?' }]);
  const path = `/inbox/replies/${before.unanswered[0]?.id ?? ''}/answer`;
  expect(
    (await owner(shop.claims, 'post', path, { answer: 'Yes, we repair tandems.' })).status,
  ).toBe(204);
  const reply = await visitor(shop.token, 'questions', { question: 'Do you repair tandems?' });
  expect(reply.body).toMatchObject({
    answer: expect.stringContaining('Yes, we repair tandems.') as string,
    sources: [{ title: 'Answer from the owner', page: 0 }],
  });
  const after = await inboxOf(shop.claims);
  expect([after.unanswered.length, after.ownAnswers.length]).toEqual([0, 1]);
  await owner(shop.claims, 'delete', `/inbox/answers/${after.ownAnswers[0]?.id ?? ''}`);
  expect(
    (await visitor(shop.token, 'questions', { question: 'Do you repair tandems?' })).body,
  ).toMatchObject({ answer: null });
});

test('a visitor can rate only replies of their own session', async () => {
  const shop = await makeShop();
  const { id } = (await visitor(shop.token, 'questions', KNOWN)).body as { id: string };
  const rating = { helpful: false };
  expect((await visitor(await shop.start(), `replies/${id}/rating`, rating)).status).toBe(404);
  expect((await inboxOf(shop.claims)).unhelpful).toEqual([]);
  expect((await visitor(shop.token, `replies/${id}/rating`, rating)).status).toBe(200);
  expect((await inboxOf(shop.claims)).unhelpful).toMatchObject([{ id, question: KNOWN.question }]);
  await owner(shop.claims, 'delete', `/inbox/replies/${id}`);
  expect((await inboxOf(shop.claims)).unhelpful).toEqual([]);
});

test('without credits a visitor can leave a message', async () => {
  const shop = await makeShop();
  await setCredits(shop.ownerId, 0);
  expect((await visitor(shop.token, 'questions', KNOWN)).body).toEqual({ error: 'no_credits' });
  for (const bad of [
    { email: 'no', message: 'Hi' },
    { email: 'a@example.com', message: '' },
    { email: 'a@example.com', message: 'x'.repeat(2001) },
  ]) {
    expect((await visitor(shop.token, 'messages', bad)).status).toBe(400);
  }
  const message = { email: 'visitor@example.com', message: 'Please call me' };
  expect((await visitor(shop.token, 'messages', message)).status).toBe(200);
  const { messages } = await inboxOf(shop.claims);
  expect(messages).toMatchObject([message]);
  await owner(shop.claims, 'delete', `/inbox/messages/${messages[0]?.id ?? ''}`);
  expect((await inboxOf(shop.claims)).messages).toEqual([]);
});

test('questions and messages are deleted after 30 days', async () => {
  const shop = await makeShop();
  await visitor(shop.token, 'questions', { question: 'An old question?' });
  await visitor(shop.token, 'questions', { question: 'A new question?' });
  await admin.query(
    "UPDATE replies SET created_at = now() - interval '31 days' WHERE question = 'An old question?'",
  );
  await admin.query(
    `INSERT INTO blocked_sites (owner_id, bot_id, origin, last_seen)
     SELECT owner_id, id, 'https://old.example', now() - interval '31 days' FROM bots`,
  );
  await db.pool.query('SELECT delete_old_conversations()');
  expect((await admin.query('SELECT FROM blocked_sites')).rowCount).toBe(0);
  expect((await inboxOf(shop.claims)).unanswered).toMatchObject([{ question: 'A new question?' }]);
});

test('warnings: low, empty and expiring', () => {
  const now = Date.now();
  const batch = (days: number, remaining = 10) => ({
    remaining,
    expiresAt: new Date(now + days * 86_400_000),
  });
  expect(warningsFor(50, 100, [batch(20)], now)).toEqual([]);
  expect(warningsFor(20, 100, [batch(20)], now)).toEqual(['low']);
  expect(warningsFor(50, 100, [batch(6)], now)).toEqual(['expiring']);
  expect(warningsFor(0, 0, [], now)).toEqual(['empty']);
});

test('the database functions need an owner', async () => {
  for (const call of [
    'grant_free_credits()',
    'reserve_credit(gen_random_uuid())',
    "start_payment('starter', 'fake')",
  ]) {
    await expect(db.pool.query(`SELECT ${call}`)).rejects.toThrow('no owner set');
  }
  const { rows } = await withOwner(db.pool, 'user_x', (client) =>
    client.query("SELECT confirm_payment('fake', 'm1', 'unknown', 5) AS result"),
  );
  expect(rows).toEqual([{ result: 'unknown' }]);
});
