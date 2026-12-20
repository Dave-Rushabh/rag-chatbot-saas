import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { issuerFromPublishableKey } from '../src/env.js';

// "npm test" builds first, so dist/ is the code that a Docker image would run.
const dist = fileURLToPath(new URL('../dist/', import.meta.url));

const clerkKey = (host: string) => `pk_test_${Buffer.from(`${host}$`).toString('base64')}`;
const settings = {
  PATH: process.env['PATH'] ?? '',
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://app:app@localhost:1/none',
  REDIS_URL: 'redis://localhost:1',
  APP_ORIGIN: 'http://localhost:3000',
  FILES_DIR: '/tmp/unused',
  VISITOR_TOKEN_SECRET: 'only-for-this-test-only-for-this-test',
};
const run = (env: Record<string, string>) =>
  spawnSync(process.execPath, [`${dist}main.js`], { env, encoding: 'utf8', timeout: 10_000 });

test('the production build does not contain the test sign-in', () => {
  const files = readdirSync(dist, { recursive: true, encoding: 'utf8' });
  expect(files).toContain('main.js');
  expect(files.filter((file) => /stub|test/i.test(file))).toEqual([]);
  const code = files
    .filter((file) => file.endsWith('.js'))
    .map((file) => readFileSync(dist + file, 'utf8'));
  expect(code.join('\n')).not.toMatch(/sign-in-stub|createLocalJWKSet|generateKeyPair/);
});

test('without Clerk keys the API refuses to start, whatever else is set', () => {
  const result = run({
    ...settings,
    AUTH_STUB: 'true',
    SKIP_AUTH: '1',
    NODE_ENV: 'test',
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/Refusing to start[\s\S]*CLERK_PUBLISHABLE_KEY/);
});

test('a live Clerk key or a wrong origin stops the API', () => {
  const live = `pk_live_${Buffer.from('clerk.example.com$').toString('base64')}`;
  expect(run({ ...settings, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: live }).status).toBe(1);
  for (const origin of ['*', 'http://example.com', 'https://example.com/path']) {
    const key = clerkKey('demo.clerk.accounts.dev');
    const result = run({
      ...settings,
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: key,
      APP_ORIGIN: origin,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('APP_ORIGIN');
  }
});

test('the issuer is read only from a real Clerk development key', () => {
  expect(issuerFromPublishableKey(clerkKey('demo-1.clerk.accounts.dev'))).toBe(
    'https://demo-1.clerk.accounts.dev',
  );
  for (const host of [
    'evil.example',
    'evil.example/.clerk.accounts.dev',
    'clerk.accounts.dev.evil',
  ]) {
    expect(issuerFromPublishableKey(clerkKey(host))).toBeNull();
  }
});
