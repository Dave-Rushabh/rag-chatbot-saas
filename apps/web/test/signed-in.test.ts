import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

/**
 * Runs the real production server with Clerk's real library, signed in. The tokens are made
 * here. CLERK_API_URL points Clerk's library to a stand-in that gives out this test's own
 * public key. Clerk's website is not used.
 */
const file = fileURLToPath(new URL('../.next/standalone/apps/web/server.js', import.meta.url));
const url = 'http://localhost:3189';
const ID = '00000000-0000-4000-8000-000000000000';

let web: ChildProcess;
let api: Server;
let sign: (claims?: JWTPayload) => Promise<string>;
let received: {
  method: string;
  url: string;
  headers: NodeJS.Dict<string | string[]>;
  body: Buffer;
}[];
let answer: { status: number; body?: object };

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const key = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256', use: 'sig' };
  sign = (claims = {}) => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      iss: 'https://stub.clerk.accounts.dev',
      sub: 'user_asha',
      sid: 'sess_1',
      azp: url,
      v: 2,
      sts: 'active',
      fva: [1, 1],
      iat: now - 5,
      nbf: now - 10,
      exp: now + 60,
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test', typ: 'JWT', cat: 'cl_B7d4PD111AAA' })
      .sign(privateKey);
  };
  api = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      if (req.url === '/v1/jwks') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ keys: [key] }));
        return;
      }
      received.push({
        method: req.method ?? '',
        url: req.url ?? '',
        headers: req.headers,
        body: Buffer.concat(chunks),
      });
      res.writeHead(answer.status, { 'content-type': 'application/json' });
      res.end(answer.body ? JSON.stringify(answer.body) : undefined);
    });
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
  const apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  web = spawn(process.execPath, [file], {
    stdio: 'ignore',
    env: {
      PATH: process.env['PATH'] ?? '',
      NODE_ENV: 'production',
      HOSTNAME: 'localhost',
      PORT: '3189',
      APP_ORIGIN: url,
      WIDGET_ORIGIN: 'http://localhost:3002',
      API_URL: apiUrl,
      CLERK_API_URL: apiUrl,
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from('stub.clerk.accounts.dev$').toString('base64')}`,
      CLERK_SECRET_KEY: 'sk_test_not_a_real_key',
    },
  });
  await vi.waitFor(async () => {
    expect((await fetch(`${url}/api/health`)).status).toBe(200);
  }, 30_000);
});
afterAll(() => {
  web.kill();
  api.close();
});
beforeEach(() => {
  received = [];
  answer = { status: 200, body: { ok: true } };
});

async function send(path: string, claims?: JWTPayload, init: RequestInit = {}) {
  const now = Math.floor(Date.now() / 1000);
  return fetch(url + path, {
    redirect: 'manual',
    ...init,
    headers: {
      cookie: `__session=${await sign(claims)}; __client_uat=${now - 60}; __clerk_db_jwt=dvb_test`,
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
