import {
  createLogger,
  FakeChatModel,
  FakeEmbedder,
  LocalFileStore,
  PgVectorStore,
  withOwner,
  type DocumentJob,
} from '@rag/shared';
import type { JWTPayload } from 'jose';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Webhook } from 'standardwebhooks';
import request from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createTestDatabase } from '../../../packages/shared/test/database.js';
import { makePdf } from '../../../packages/shared/test/pdf.js';
import { processDocument } from '../../worker/src/process-document.js';
import { createApp, type AppOptions } from '../src/app.js';
import { createSignInStub } from './sign-in-stub.js';

process.env['LOG_LEVEL'] = 'silent';

const SECRET = `whsec_${Buffer.from('a test secret, not a real one!').toString('base64')}`;
const ASHA: JWTPayload = { sub: 'user_asha' };
const RAVI: JWTPayload = { sub: 'user_ravi', email: 'ravi@example.com' };

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let stub: Awaited<ReturnType<typeof createSignInStub>>;
let folder: string;
let options: AppOptions;
let app: ReturnType<typeof createApp>;
const jobs: DocumentJob[] = [];

beforeAll(async () => {
  db = await createTestDatabase();
  stub = await createSignInStub();
  folder = await mkdtemp(join(tmpdir(), 'separation-'));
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
    clerkWebhookSecret: SECRET,
  };
  app = createApp(options);
  for (const claims of [ASHA, RAVI]) tokens.set(claims, await stub.token(claims));
  await addDocument(ASHA, 'The secret discount of Asha is 42 percent.');
  await addDocument(RAVI, 'The secret discount of Ravi is 17 percent.');
});
afterAll(async () => {
  await db.drop();
  await rm(folder, { recursive: true });
});

const send = (method: 'get' | 'post' | 'delete', path: string) => request(app)[method](path);

/** Sends a request as one owner. The tokens are made once, in beforeAll. */
const tokens = new Map<JWTPayload, string>();
const as = (claims: JWTPayload, method: 'get' | 'post' | 'delete', path: string) =>
  send(method, path).set('Authorization', `Bearer ${tokens.get(claims) ?? ''}`);

async function addDocument(claims: JWTPayload, text: string) {
  const reply = await as(claims, 'post', '/v1/documents')
    .set('Content-Type', 'application/pdf')
    .send(Buffer.from(makePdf([[text]])));
  for (const job of jobs.splice(0)) await processDocument(options, job);
  return (reply.body as { id: string }).id;
}
const documentIds = async (claims: JWTPayload) =>
  (
    (await as(claims, 'get', '/v1/documents')).body as { documents: { id: string }[] }
  ).documents.map(({ id }) => id);

/**
 * One check per route: Ravi tries to reach Asha's data. A new route without an entry here
 * makes the first test fail, so this list cannot be forgotten.
 */
const CHECKS: Record<string, () => Promise<void>> = {
  'GET /v1/me': async () => {
    const [mine, other] = [await as(RAVI, 'get', '/v1/me'), await as(ASHA, 'get', '/v1/me')];
    expect((mine.body as { id: string }).id).not.toBe((other.body as { id: string }).id);
  },
  'GET /v1/documents': async () => {
    const ravi = await documentIds(RAVI);
    expect(ravi).toHaveLength(1);
    expect(await documentIds(ASHA)).not.toContain(ravi[0]);
  },
  'POST /v1/documents': async () => {
    const before = await documentIds(ASHA);
    await addDocument(RAVI, 'Another document of Ravi.');
    expect(await documentIds(ASHA)).toEqual(before);
  },
  'DELETE /v1/documents/:id': async () => {
    const before = await documentIds(ASHA);
    expect((await as(RAVI, 'delete', `/v1/documents/${before[0] ?? ''}`)).status).toBe(404);
    expect(await documentIds(ASHA)).toEqual(before);
  },
  'POST /v1/questions': async () => {
    const reply = await as(RAVI, 'post', '/v1/questions').send({
      question: 'What is the secret discount of Asha?',
      history: [{ question: 'Tell me about Asha', answer: '42 percent' }],
    });
    expect(JSON.stringify(reply.body)).toContain('17 percent');
    expect(JSON.stringify((reply.body as { sources: unknown }).sources)).not.toContain('42');
    expect((reply.body as { answer: string }).answer).not.toContain('42');
  },
};

/** Reads the real routes from Express. */
function routes(): string[] {
  interface Layer {
    route?: { path: string; methods: Record<string, boolean> };
    handle: { stack?: Layer[] };
  }
  const walk = (layers: Layer[], prefix: string): string[] =>
    layers.flatMap(({ route, handle }) =>
      route
        ? Object.keys(route.methods).map(
            (method) => `${method.toUpperCase()} ${prefix}${route.path}`,
          )
        : walk(handle.stack ?? [], '/v1'),
    );
  return walk((app.router as unknown as { stack: Layer[] }).stack, '');
}

test('every route is known: public, signed by Clerk, or checked below', () => {
  const others = ['GET /health/live', 'GET /health/ready', 'POST /webhooks/clerk'];
  expect(routes().sort()).toEqual([...others, ...Object.keys(CHECKS)].sort());
});

test.each(Object.entries(CHECKS))(
  '%s: an owner cannot reach another owner',
  async (_name, check) => {
    await check();
  },
);

test.each(Object.keys(CHECKS))('%s needs sign-in', async (route) => {
  const [method = '', path = ''] = route.split(' ');
  const name = method.toLowerCase() as 'get' | 'post' | 'delete';
  expect((await request(app)[name](path)).status).toBe(401);
});

// The test signs with another implementation than the one in src/, so both must agree.
const clerkSends = (event: object, { id = 'msg_1', at = new Date(), secret = SECRET } = {}) => {
  const body = JSON.stringify(event);
  return request(app)
    .post('/webhooks/clerk')
    .set({
      'content-type': 'application/json',
      'svix-id': id,
      'svix-timestamp': String(Math.floor(at.getTime() / 1000)),
      'svix-signature': new Webhook(secret).sign(id, at, body),
    })
    .send(body);
};
const deleted = (id: string) => ({ type: 'user.deleted', data: { id, deleted: true } });

test('a webhook with a wrong, old or missing signature deletes nothing', async () => {
  const before = await documentIds(ASHA);
  const other = `whsec_${Buffer.from('somebody else made this secret').toString('base64')}`;
  const hour = 3_600_000;
  for (const reply of [
    await clerkSends(deleted('user_asha'), { secret: other }),
    await clerkSends(deleted('user_asha'), { at: new Date(Date.now() - hour) }),
    await clerkSends(deleted('user_asha'), { at: new Date(Date.now() + hour) }),
    await clerkSends(deleted('user_ravi')).set('svix-id', 'msg_other'),
    await request(app).post('/webhooks/clerk').send(deleted('user_asha')),
  ]) {
    expect([reply.status, reply.body]).toEqual([401, { error: 'bad_signature' }]);
  }
  expect(await documentIds(ASHA)).toEqual(before);

  const off = createApp({ ...options, clerkWebhookSecret: undefined });
  expect((await request(off).post('/webhooks/clerk').send(deleted('user_asha'))).status).toBe(404);
});

test('deleting a Clerk account deletes that owner only, and a repeat changes nothing', async () => {
  const raviFiles = (await documentIds(RAVI)).length;
  expect((await clerkSends(deleted('user_asha'), { id: 'msg_delete' })).status).toBe(204);

  expect(await readdir(folder)).toHaveLength(raviFiles);
  expect(await documentIds(RAVI)).toHaveLength(raviFiles);
  const rows = await withOwner(db.pool, 'user_asha', async (client) => {
    const documents = await client.query('SELECT id FROM documents');
    const passages = await client.query('SELECT id FROM passages');
    return documents.rows.length + passages.rows.length;
  });
  expect(rows).toBe(0);

  // The same person comes back and uploads again. The old message arrives once more.
  await addDocument(ASHA, 'A new start.');
  expect((await clerkSends(deleted('user_asha'), { id: 'msg_delete' })).status).toBe(204);
  expect(await documentIds(ASHA)).toHaveLength(1);
});

test('other messages from Clerk are accepted and change nothing', async () => {
  const before = await documentIds(RAVI);
  const event = { type: 'user.updated', data: { id: 'user_ravi' } };
  expect((await clerkSends(event, { id: 'msg_update' })).status).toBe(204);
  expect(await documentIds(RAVI)).toEqual(before);
});
