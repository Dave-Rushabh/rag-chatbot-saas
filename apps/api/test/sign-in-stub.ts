import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import type { AuthOptions } from '../src/auth.js';

/**
 * Test-only replacement for Clerk: it signs tokens with a key made for one test run.
 *
 * It cannot be switched on in production, because there is no switch. This file is outside
 * src/, so the build never contains it, and main.ts always reads the keys from Clerk.
 * production-build.test.ts checks both.
 */
export async function createSignInStub() {
  const issuer = 'https://stub.clerk.accounts.dev';
  const origin = 'http://localhost:3000';
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'stub', alg: 'RS256' };
  const auth: AuthOptions = {
    issuer,
    allowedOrigins: [origin],
    approvedEmails: ['asha@example.com', 'ravi@example.com'],
    keys: createLocalJWKSet({ keys: [jwk] }),
  };

  /** A token as Clerk makes it. Set a claim to undefined to leave it out. */
  const token = (claims: JWTPayload = {}, key = privateKey, cat = 'cl_B7d4PD111AAA') => {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      iss: issuer,
      sub: 'user_asha',
      sid: 'sess_1',
      azp: origin,
      v: 2,
      sts: 'active',
      fva: [1, 1],
      email: 'asha@example.com',
      email_verified: true,
      iat: now,
      exp: now + 60,
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'stub', cat })
      .sign(key);
  };
  return { auth, token, issuer, origin };
}
