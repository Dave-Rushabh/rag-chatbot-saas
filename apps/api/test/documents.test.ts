import {
  createLogger,
  FakeChatModel,
  FakeEmbedder,
  LIMITS,
  LocalFileStore,
  PgVectorStore,
  type DocumentJob,
} from '@rag/shared';
import { Redis } from 'ioredis';
import type { JWTPayload } from 'jose';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createTestDatabase } from '../../../packages/shared/test/database.js';
import { makePdf } from '../../../packages/shared/test/pdf.js';
import { processDocument } from '../../worker/src/process-document.js';
import { isSupported } from '../src/answer.js';
import { createApp, type AppOptions } from '../src/app.js';
import { FakePayments } from '../src/payments.js';
import { cleanTitle } from '../src/documents.js';
import { createRateLimiter } from '../src/rate-limit.js';
import { createSignInStub } from './sign-in-stub.js';

process.env['LOG_LEVEL'] = 'silent';

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let stub: Awaited<ReturnType<typeof createSignInStub>>;
let folder: string;
let options: AppOptions;
let app: ReturnType<typeof createApp>;
const jobs: DocumentJob[] = [];
const asha: JWTPayload = {};
const ravi: JWTPayload = { sub: 'user_ravi', email: 'ravi@example.com' };

beforeAll(async () => {
  db = await createTestDatabase();
  stub = await createSignInStub();
  folder = await mkdtemp(join(tmpdir(), 'api-'));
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
    devSites: [],
    tokenSecret: new Uint8Array(32).fill(7),
  };
  app = createApp(options);
});
afterAll(async () => {
  await db.drop();
  await rm(folder, { recursive: true });
});

const bearer = async (claims: JWTPayload) => `Bearer ${await stub.token(claims)}`;
const upload = async (claims: JWTPayload, data: Uint8Array, name = 'Prices.pdf', target = app) =>
  request(target)
    .post('/v1/documents')
    .set('Authorization', await bearer(claims))
    .set('Content-Type', 'application/pdf')
    .set('X-File-Name', encodeURIComponent(name))
    .send(Buffer.from(data));
const ask = async (claims: JWTPayload, question: unknown, target = app) =>
  request(target)
    .post('/v1/questions')
    .set('Authorization', await bearer(claims))
    .send({ question });
const list = async (claims: JWTPayload) =>
  (
    await request(app)
      .get('/v1/documents')
      .set('Authorization', await bearer(claims))
  ).body as { documents: { id: string; title: string; status: string; pageCount: number }[] };
const remove = async (claims: JWTPayload, id: string) =>
  request(app)
    .delete(`/v1/documents/${id}`)
    .set('Authorization', await bearer(claims));
const runJobs = async () => {
  for (const job of jobs.splice(0)) await processDocument(options, job);
};

test('from upload to answer, and only for the owner', async () => {
  const pdf = makePdf([['We open at nine.'], ['Delivery to Surat costs 600 rupees.']]);
  const uploaded = await upload(asha, pdf);
  expect(uploaded.status).toBe(202);
  expect(uploaded.body).toMatchObject({ title: 'Prices', status: 'uploaded' });
  await runJobs();
  expect((await list(asha)).documents).toMatchObject([
    { title: 'Prices', status: 'ready', pageCount: 2 },
  ]);

  const mine = await ask(asha, 'What does delivery to Surat cost?');
  expect(mine.body).toEqual({
    searchedFor: 'What does delivery to Surat cost?',
    answer: 'Delivery to Surat costs 600 rupees.',
    english: {
      question: 'What does delivery to Surat cost?',
      answer: 'Delivery to Surat costs 600 rupees.',
    },
    sources: [{ title: 'Prices', page: 2, text: 'Delivery to Surat costs 600 rupees.' }],
  });
  expect((await ask(asha, 'Do elephants fly?')).body).toMatchObject({ answer: null, sources: [] });

  // Another owner sees nothing, finds nothing and can delete nothing.
  expect((await list(ravi)).documents).toEqual([]);
  expect((await ask(ravi, 'What does delivery to Surat cost?')).body).toMatchObject({
    answer: null,
    sources: [],
  });
  const { id } = uploaded.body as { id: string };
  expect((await remove(ravi, id)).status).toBe(404);
  expect((await list(asha)).documents).toHaveLength(1);

  // The owner deletes it: the file and the passages are gone too.
  expect((await remove(asha, id)).status).toBe(204);
  expect((await list(asha)).documents).toEqual([]);
  expect(await readdir(folder)).toEqual([]);
  expect((await ask(asha, 'What does delivery to Surat cost?')).body).toMatchObject({
    answer: null,
  });
});

test.each([
  ['not on the list', { email: 'someone@example.com' }],
  ['not verified', { email_verified: false }],
  ['not verified, as text', { email_verified: 'false' }],
  ['without the second claim', { email_verified: undefined }],
  ['missing', { email: undefined }],
])('an owner whose email is %s cannot use the AI', async (_name, claims) => {
  expect((await upload(claims, makePdf([['x']]))).body).toEqual({ error: 'not_approved' });
  expect((await ask(claims, 'Anything at all?')).status).toBe(403);
});

test('deleting needs a second factor from the last 10 minutes', async () => {
  const uploaded = await upload(asha, makePdf([['x']]));
  const { id } = uploaded.body as { id: string };
  const refused = await remove({ ...asha, fva: [11, 11] }, id);
  expect([refused.status, refused.body]).toEqual([403, { error: 'verify_again' }]);
  expect((await remove(asha, id)).status).toBe(204);
  expect((await remove(asha, "1' OR '1'='1")).status).toBe(404);
  jobs.length = 0;
});

test('only PDF files of a normal size are stored', async () => {
  const html = await upload(asha, Buffer.from('<script>alert(1)</script>'));
  expect([html.status, html.body]).toEqual([415, { error: 'not_a_pdf' }]);
  const large = await upload(asha, Buffer.alloc(LIMITS.fileBytes + 1, '%PDF-'));
  expect([large.status, large.body]).toEqual([413, { error: 'too_large' }]);
  const wrongType = await request(app)
    .post('/v1/documents')
    .set('Authorization', await bearer(asha))
    .set('Content-Type', 'text/html')
    .send('%PDF-1.4');
  expect(wrongType.status).toBe(415);
  expect(await readdir(folder)).toEqual([]);
});

test('a file name is cleaned and is never a path', () => {
  expect(cleanTitle(encodeURIComponent('../../etc/Price list.PDF'))).toBe('Price list');
  expect(cleanTitle(encodeURIComponent('C:\\docs\\a\u0000\u202Eb.pdf'))).toBe('ab');
  expect(cleanTitle('%E0%A4%A')).toBe('Untitled document');
  expect(cleanTitle(undefined)).toBe('Untitled document');
  expect(cleanTitle('a'.repeat(500))).toHaveLength(200);
});

test('the document limit holds when many uploads arrive together', async () => {
  const claims = { sub: 'user_many' };
  const replies = await Promise.all(
    Array.from({ length: LIMITS.documentsPerOwner + 3 }, () => upload(claims, makePdf([['x']]))),
  );
  expect(replies.filter((reply) => reply.status === 202)).toHaveLength(LIMITS.documentsPerOwner);
  expect(replies.filter((reply) => reply.status === 409)).toHaveLength(3);
  expect(await readdir(folder)).toHaveLength(LIMITS.documentsPerOwner); // refused files are gone
  jobs.length = 0;
});

test('a document that cannot be queued is shown as failed', async () => {
  const claims = { sub: 'user_queue' };
  const broken = createApp({ ...options, queue: { add: () => Promise.reject(new Error('down')) } });
  expect((await upload(claims, makePdf([['x']]), 'a.pdf', broken)).status).toBe(500);
  expect((await list(claims)).documents).toMatchObject([{ status: 'failed' }]);
});

test('questions must be short text', async () => {
  for (const question of [undefined, '', 'ab', 'x'.repeat(501), ['a', 'b', 'c'], { a: 1 }]) {
    expect((await ask(asha, question)).body).toEqual({ error: 'bad_question' });
  }
});

test('a follow-up is searched as a full question, and the history is limited', async () => {
  const claims = { ...asha, sub: 'user_follow' };
  await upload(claims, makePdf([['Delivery to Surat costs 600 rupees.']]));
  await runJobs();
  const send = async (history: unknown) =>
    request(app)
      .post('/v1/questions')
      .set('Authorization', await bearer(claims))
      .send({ question: 'And how long?', history });
  expect((await send([])).body).toMatchObject({ answer: null, searchedFor: 'And how long?' });
  const turn = { question: 'What is the price of delivery to Surat?', answer: '600 rupees' };
  expect((await send([turn])).body).toMatchObject({
    answer: 'Delivery to Surat costs 600 rupees.',
    searchedFor: 'What is the price of delivery to Surat? And how long?',
  });
  for (const bad of [
    [turn, turn, turn, turn],
    [{ ...turn, role: 'system' }],
    [{ ...turn, answer: 'x'.repeat(1001) }],
    'text',
  ]) {
    expect((await send(bad)).status).toBe(400);
  }
});

test('too many questions are refused, and each owner has their own count', async () => {
  const redis = new Redis(process.env['TEST_REDIS_URL'] ?? '');
  const limited = createApp({ ...options, limit: createRateLimiter(redis) });
  const first = { ...asha, sub: `user_${randomUUID()}` };
  const second = { ...asha, sub: `user_${randomUUID()}` };
  for (let i = 0; i < LIMITS.questionsPerMinute; i += 1) {
    expect((await ask(first, 'Are you open?', limited)).status).toBe(200);
  }
  expect((await ask(first, 'Are you open?', limited)).body).toEqual({ error: 'slow_down' });
  expect((await ask(second, 'Are you open?', limited)).status).toBe(200);
  const keys = await redis.keys('limit:ask:user_*');
  for (const key of keys) expect(await redis.ttl(key)).toBeGreaterThan(0);
  await redis.del(keys);
  redis.disconnect();
});

test('an answer with invented facts becomes "I do not know"', async () => {
  const source = {
    documentId: 'a',
    title: 'A',
    page: 1,
    text: 'A full service costs 1,200 rupees and takes 3 days.',
  };
  const supported = (answer: string) => isSupported(answer, 'What does a service cost?', [source]);
  expect(supported('A full service costs 1,200 rupees.')).toBe(true);
  expect(supported('It costs 1200 rupees.')).toBe(true);
  expect(supported('A full service costs 1,500 rupees.')).toBe(false);
  expect(supported('Bananas contain plenty of potassium.')).toBe(false);

  const claims = { ...asha, sub: 'user_invent' };
  await upload(claims, makePdf([['A full service costs 1,200 rupees.']]));
  await runJobs();
  const inventing = createApp({
    ...options,
    model: {
      name: 'inventing',
      rewrite: (question) => Promise.resolve(question),
      translate: () => Promise.resolve(null),
      reply: (_question, passages) =>
        Promise.resolve({ answer: 'A full service costs 999 rupees.', sources: passages }),
    },
  });
  expect((await ask(claims, 'What does a full service cost?', inventing)).body).toMatchObject({
    answer: null,
    sources: [],
  });
});
