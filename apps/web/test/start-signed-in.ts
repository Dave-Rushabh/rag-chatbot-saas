import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { spawn } from 'node:child_process';
import { cpSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { expect, vi } from 'vitest';

export interface Received {
  method: string;
  url: string;
  headers: NodeJS.Dict<string | string[]>;
  body: Buffer;
}

/**
 * Runs the real production server with Clerk's real library, signed in. The tokens are made
 * here. CLERK_API_URL points Clerk's library to a stand-in that gives out this test's own
 * public key. Clerk's website is not used. `answer` plays the role of our API.
 */
export async function startSignedIn(
  port: number,
  answer: (request: Received) => { status: number; body?: object },
) {
  const file = fileURLToPath(new URL('../.next/standalone/apps/web/server.js', import.meta.url));
  // The Docker image copies the built scripts and styles next to the server in the same way.
  const built = new URL('../.next/', import.meta.url);
  cpSync(new URL('static', built), new URL('standalone/apps/web/.next/static', built), {
    recursive: true,
  });
  const url = `http://localhost:${port}`;
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const key = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256', use: 'sig' };
  const sign = (claims: JWTPayload = {}) => {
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
  /** The cookies that Clerk sets in a browser. */
  const cookies = async (claims?: JWTPayload) => ({
    __session: await sign(claims),
    __client_uat: String(Math.floor(Date.now() / 1000) - 60),
    __clerk_db_jwt: 'dvb_test',
  });

  const api = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const { status, body } =
        req.url === '/v1/jwks'
          ? { status: 200, body: { keys: [key] } }
          : answer({
              method: req.method ?? '',
              url: req.url ?? '',
              headers: req.headers,
              body: Buffer.concat(chunks),
            });
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(body ? JSON.stringify(body) : undefined);
    });
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
  const apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  const web = spawn(process.execPath, [file], {
    stdio: 'ignore',
    env: {
      PATH: process.env['PATH'] ?? '',
      NODE_ENV: 'production',
      HOSTNAME: 'localhost',
      PORT: String(port),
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
  return {
    url,
    cookies,
    stop() {
      web.kill();
      api.close();
    },
  };
}
