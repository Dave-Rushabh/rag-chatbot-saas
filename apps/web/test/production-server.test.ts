import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { loadAccount } from '../src/lib/account';
import { EXAMPLE_PLANS } from '../src/lib/example-plans';

// "npm test" builds first. These tests run the same server file as the Docker image.
const server = fileURLToPath(new URL('../.next/standalone/apps/web/server.js', import.meta.url));

// Correct shape, but they belong to no real Clerk application.
const settings = {
  PATH: process.env['PATH'] ?? '',
  NODE_ENV: 'production' as const,
  // Not 127.0.0.1: Next.js would treat Clerk's internal rewrite to localhost as another server.
  HOSTNAME: 'localhost',
  PORT: '3187',
  APP_ORIGIN: 'http://localhost:3187',
  API_URL: 'http://127.0.0.1:1',
  WIDGET_ORIGIN: 'http://localhost:3002',
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from('stub.clerk.accounts.dev$').toString('base64')}`,
  CLERK_SECRET_KEY: 'sk_test_not_a_real_key',
};
const url = 'http://localhost:3187';
let web: ChildProcess;

beforeAll(async () => {
  web = spawn(process.execPath, [server], { env: settings, stdio: 'ignore' });
  await vi.waitFor(async () => {
    expect((await fetch(`${url}/api/health`)).status).toBe(200);
  }, 30_000);
});
afterAll(() => {
  web.kill();
});

test.each(['NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', 'CLERK_SECRET_KEY'] as const)(
  'without %s the website refuses to start',
  (name) => {
    const result = spawnSync(process.execPath, [server], {
      env: { ...settings, [name]: '', PORT: '3188' },
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`Refusing to start`);
    expect(result.stderr).toContain(name);
  },
);

test('the public page opens without sign-in and has a strict security policy', async () => {
  const reply = await fetch(url);
  expect(reply.status).toBe(200);
  expect(await reply.text()).toContain('answers from your own documents');
  const policy = reply.headers.get('content-security-policy') ?? '';
  expect(policy).toMatch(/script-src[^;]*'nonce-/);
  expect(policy).toContain("frame-ancestors 'none'");
  const scripts = /script-src ([^;]*)/.exec(policy)?.[1];
  expect(scripts).not.toContain("'unsafe-eval'");
});

test('the prices on the public page are the plans in the database', () => {
  const sql = readFileSync(
    new URL('../../../packages/shared/migrations/0005_credits.sql', import.meta.url),
    'utf8',
  );
  for (const { name, credits, days, rupees } of EXAMPLE_PLANS) {
    expect(sql).toContain(`'${name}', ${rupees * 100}, ${credits}, ${days})`);
  }
});

test('the dashboard sends a signed-out visitor to sign in', async () => {
  const forged = `x.${Buffer.from('{"sub":"user_asha"}').toString('base64url')}.x`;
  for (const headers of [
    {},
    { Cookie: `__session=${forged}` },
    { Authorization: `Bearer ${forged}` },
    // CVE-2025-29927: this header once skipped the middleware in Next.js.
    { 'x-middleware-subrequest': 'src/proxy:src/proxy:src/proxy:src/proxy:src/proxy' },
  ] as Record<string, string>[]) {
    const reply = await fetch(`${url}/dashboard`, { headers, redirect: 'manual' });
    expect(reply.status).toBe(307);
    expect(new URL(reply.headers.get('location') ?? '').pathname).toBe('/sign-in');
    expect(await reply.text()).not.toContain('Credits');
  }
});

test('the owner routes refuse other websites and signed-out visitors', async () => {
  const id = '00000000-0000-4000-8000-000000000000';
  for (const [method, path] of [
    ['GET', '/api/owner/documents'],
    ['POST', '/api/owner/documents'],
    ['DELETE', `/api/owner/documents/${id}`],
    ['POST', '/api/owner/questions'],
  ] as const) {
    const send = (site?: string) =>
      fetch(url + path, { method, headers: site ? { 'Sec-Fetch-Site': site } : {} });
    for (const site of [undefined, 'cross-site', 'same-site', 'none']) {
      expect(await (await send(site)).json()).toEqual({ error: 'wrong_origin' });
    }
    const signedOut = await send('same-origin');
    expect([signedOut.status, await signedOut.json()]).toEqual([401, { error: 'not_signed_in' }]);
  }
  for (const path of ['documents/..%2Fme', 'me', '%2e%2e/health/ready', 'widget/../me']) {
    expect((await fetch(`${url}/api/owner/${path}`, { method: 'DELETE' })).status).toBe(404);
  }
});

test('the account request handles each API answer', async () => {
  let status = 200;
  let sent: string | undefined;
  const api = createServer((req, res) => {
    sent = req.headers.authorization;
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'a', createdAt: '2026-12-20T00:00:00Z', credits: 0 }));
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
  const apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;

  expect(await loadAccount(apiUrl, 'token')).toMatchObject({ status: 'ok', account: { id: 'a' } });
  expect(sent).toBe('Bearer token');
  status = 403;
  expect(await loadAccount(apiUrl, 'token')).toEqual({ status: 'second_factor_required' });
  status = 500;
  expect(await loadAccount(apiUrl, 'token')).toEqual({ status: 'unavailable' });
  api.close();
  expect(await loadAccount('http://127.0.0.1:1', 'token')).toEqual({ status: 'unavailable' });
});
