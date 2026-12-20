import { createLogger, FakeChatModel, FakeEmbedder, PgVectorStore } from '@rag/shared';
import { generateKeyPair, SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createTestDatabase } from '../../../packages/shared/test/database.js';
import { createApp, type AppOptions } from '../src/app.js';
import { FakePayments } from '../src/payments.js';
import { createSignInStub } from './sign-in-stub.js';

process.env['LOG_LEVEL'] = 'silent';

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let stub: Awaited<ReturnType<typeof createSignInStub>>;
let app: ReturnType<typeof createApp>;
let redisUp = true;

const makeApp = (changes: Partial<AppOptions> = {}) =>
  createApp({
    pool: db.pool,
    pingRedis: () => (redisUp ? Promise.resolve() : Promise.reject(new Error('down'))),
    auth: stub.auth,
    log: createLogger('test'),
    limit: () => Promise.resolve(true),
    files: {
      put: () => Promise.resolve(),
      get: () => Promise.reject(new Error('unused')),
      remove: () => Promise.resolve(),
    },
    queue: { add: () => Promise.resolve() },
    store: new PgVectorStore(db.pool),
    model: new FakeChatModel(),
    embedder: new FakeEmbedder(),
    payments: new FakePayments(),
    devSites: [],
    tokenSecret: new Uint8Array(32).fill(7),
    ...changes,
  });

beforeAll(async () => {
  db = await createTestDatabase();
  stub = await createSignInStub();
  app = makeApp();
});
afterAll(() => db.drop());

const me = (token?: string) => {
  const call = request(app).get('/v1/me');
  return token === undefined ? call : call.set('Authorization', `Bearer ${token}`);
};

test('a signed-in owner with two-factor login gets their own account', async () => {
  const first = await me(await stub.token());
  expect(first.status).toBe(200);
  expect(first.body).toMatchObject({ credits: 100 });
  expect(first.headers['cache-control']).toBe('no-store');

  const { id } = first.body as { id: string };
  const again = await me(await stub.token());
  const other = await me(await stub.token({ sub: 'user_ravi' }));
  expect((again.body as { id: string }).id).toBe(id);
  expect((other.body as { id: string }).id).not.toBe(id);
});

test('an owner id in the request is ignored', async () => {
  const own = await me(await stub.token());
  const other = await me(await stub.token({ sub: 'user_ravi' }));
  const tried = await request(app)
    .get('/v1/me')
    .query({ ownerId: (other.body as { id: string }).id, sub: 'user_ravi' })
    .set('X-Owner-Id', (other.body as { id: string }).id)
    .set('Authorization', `Bearer ${await stub.token()}`);
  expect(tried.body).toEqual(own.body);
});

test('requests without a usable token are refused', async () => {
  for (const token of [undefined, '', 'abc', 'a.b.c']) {
    const reply = await me(token);
    expect(reply.status).toBe(401);
    expect(reply.body).toEqual({ error: 'not_signed_in' });
  }
});

test('tokens with a wrong signature or algorithm are refused', async () => {
  const stranger = await generateKeyPair('RS256');
  expect((await me(await stub.token({}, stranger.privateKey))).status).toBe(401);

  const [, payload, signature] = (await stub.token()).split('.');
  const none = Buffer.from('{"alg":"none"}').toString('base64url');
  expect((await me(`${none}.${payload ?? ''}.${signature ?? ''}`)).status).toBe(401);

  const hmac = await new SignJWT({ sub: 'user_asha' })
    .setProtectedHeader({ alg: 'HS256', kid: 'stub' })
    .sign(new TextEncoder().encode('x'.repeat(32)));
  expect((await me(hmac)).status).toBe(401);
});

test('another kind of token from the same Clerk instance is not a login', async () => {
  for (const cat of ['cl_B7d4PD222AAA', 'cl_B7d4PD333AAA', '']) {
    expect((await me(await stub.token({}, undefined, cat))).body).toEqual({
      error: 'not_signed_in',
    });
  }
});

const past = Math.floor(Date.now() / 1000) - 3600;
test.each([
  ['expired', { exp: past }, 401, 'not_signed_in'],
  ['from another Clerk instance', { iss: 'https://evil.clerk.accounts.dev' }, 401, 'not_signed_in'],
  ['made for another website', { azp: 'https://evil.example' }, 401, 'not_signed_in'],
  ['without an origin', { azp: undefined }, 401, 'not_signed_in'],
  ['in the old format', { v: undefined }, 401, 'not_signed_in'],
  ['with a pending setup-mfa task', { sts: 'pending' }, 403, 'session_pending'],
  ['without a second factor', { fva: [1, -1] }, 403, 'second_factor_required'],
  ['without factor information', { fva: undefined }, 403, 'second_factor_required'],
])('a token %s is refused', async (_name, claims, status, error) => {
  const reply = await me(await stub.token(claims));
  expect(reply.status).toBe(status);
  expect(reply.body).toEqual({ error });
});

test('every /v1 address needs sign-in, also ones that do not exist', async () => {
  expect((await request(app).get('/v1/anything')).status).toBe(401);
});

test('a database failure is not described to the caller', async () => {
  const broken = makeApp({
    pool: { connect: () => Promise.reject(new Error('password for db-host')) } as never,
  });
  const reply = await request(broken)
    .get('/v1/me')
    .set('Authorization', `Bearer ${await stub.token()}`);
  expect(reply.status).toBe(500);
  expect(reply.body).toEqual({ error: 'internal_error' });
});

test('the health check reports a part that is down', async () => {
  expect((await request(app).get('/health/ready')).status).toBe(200);
  redisUp = false;
  const reply = await request(app).get('/health/ready');
  redisUp = true;
  expect(reply.status).toBe(503);
  expect(reply.body).toEqual({ status: 'down', checks: { database: 'ok', redis: 'down' } });
});
