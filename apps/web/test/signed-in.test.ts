import type { JWTPayload } from 'jose';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { startSignedIn, type Received } from './start-signed-in';

const ID = '00000000-0000-4000-8000-000000000000';
let server: Awaited<ReturnType<typeof startSignedIn>>;
let received: Received[];
let answer: { status: number; body?: object };

beforeAll(async () => {
  server = await startSignedIn(3189, (request) => {
    received.push(request);
    return answer;
  });
});
afterAll(() => {
  server.stop();
});
beforeEach(() => {
  received = [];
  answer = { status: 200, body: { ok: true } };
});

async function send(path: string, claims?: JWTPayload, init: RequestInit = {}) {
  const cookies = Object.entries(await server.cookies(claims));
  return fetch(server.url + path, {
    redirect: 'manual',
    ...init,
    headers: {
      cookie: cookies.map(([name, value]) => `${name}=${value}`).join('; '),
      'sec-fetch-site': 'same-origin',
      ...(init.headers as Record<string, string> | undefined),
    },
  });
}

test('a signed-in owner sees the dashboard, and the API gets the token', async () => {
  answer.body = {
    id: ID,
    createdAt: '2026-12-20T00:00:00Z',
    credits: 5,
    approved: true,
    model: 'fake',
  };
  const page = await send('/dashboard');
  expect(page.status).toBe(200);
  expect(await page.text()).toContain('Test mode: answers come from a simple word search');
  expect(received).toMatchObject([{ method: 'GET', url: '/v1/me' }]);
  expect(received[0]?.headers.authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
});

test('an owner who is not approved gets no upload form', async () => {
  answer.body = {
    id: ID,
    createdAt: '2026-12-20T00:00:00Z',
    credits: 0,
    approved: false,
    model: 'fake',
  };
  const text = await (await send('/dashboard')).text();
  expect(text).toContain('not on the approved list');
  expect(text).not.toContain('type="file"');
});

test('a pending session, a wrong origin and an expired token do not open anything', async () => {
  const past = Math.floor(Date.now() / 1000) - 3600;
  for (const claims of [
    { sts: 'pending' },
    { azp: 'https://evil.example' },
    { exp: past, iat: past - 60 },
  ]) {
    const page = await send('/dashboard', claims);
    expect(page.status, JSON.stringify(claims)).toBe(307);
    const call = await send('/api/owner/documents', claims);
    expect(call.status, JSON.stringify(claims)).toBe(401);
  }
  expect(received).toEqual([]);
});

test('an upload reaches the API with the same bytes, and without cookies', async () => {
  answer.status = 202;
  const data = Buffer.alloc(3_000_000, 'PDF bytes ');
  const reply = await send(
    '/api/owner/documents',
    {},
    {
      method: 'POST',
      headers: { 'content-type': 'application/pdf', 'x-file-name': 'a.pdf', 'x-evil': '1' },
      body: new Uint8Array(data),
    },
  );
  expect(reply.status).toBe(202);
  expect(received[0]?.body.equals(data)).toBe(true);
  expect(received[0]?.headers).toMatchObject({
    'content-type': 'application/pdf',
    'x-file-name': 'a.pdf',
  });
  expect(received[0]?.headers.cookie).toBeUndefined();
  expect(received[0]?.headers['x-evil']).toBeUndefined();
});

test('deleting asks for the second factor again after 10 minutes', async () => {
  answer = { status: 204 };
  const path = `/api/owner/documents/${ID}`;
  const old = await send(path, { fva: [20, 20] }, { method: 'DELETE' });
  expect(old.status).toBe(403);
  expect(await old.json()).toMatchObject({ clerk_error: { reason: 'reverification-error' } });
  expect(received).toEqual([]);
  expect((await send(path, {}, { method: 'DELETE' })).status).toBe(204);
  expect(received).toMatchObject([{ method: 'DELETE', url: `/v1/documents/${ID}` }]);
});

test('even a signed-in browser cannot be used by another website', async () => {
  const reply = await send(
    '/api/owner/payments',
    {},
    {
      method: 'POST',
      headers: { 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' },
      body: '{"plan":"starter"}',
    },
  );
  expect(await reply.json()).toEqual({ error: 'wrong_origin' });
  expect(received).toEqual([]);
});
