import type { RequestHandler } from 'express';
import { errors, jwtVerify, type JWTVerifyGetKey } from 'jose';

/**
 * Owner sign-in check for the API.
 *
 * The API does not trust the dashboard. It checks Clerk's session token itself:
 *   - signature, using Clerk's public keys
 *   - issuer: our own Clerk instance and no other
 *   - expiry
 *   - allowed origin ("azp"): the token was made for our dashboard
 *   - session status ("sts"): a session that still has a task, such as setting up
 *     two-factor login, is "pending" and is not signed in
 *   - second factor ("fva"): it was really used in this session
 */
export interface AuthOptions {
  issuer: string;
  allowedOrigins: string[];
  keys: JWTVerifyGetKey;
}

export type AuthErrorCode = 'not_signed_in' | 'session_pending' | 'second_factor_required';

export class AuthError extends Error {
  override name = 'AuthError';
  constructor(
    readonly code: AuthErrorCode,
    readonly status: 401 | 403,
  ) {
    super(code);
  }
}

export async function verifyOwnerToken(token: string, options: AuthOptions): Promise<string> {
  const { payload } = await jwtVerify(token, options.keys, {
    issuer: options.issuer,
    algorithms: ['RS256'],
    requiredClaims: ['sub', 'exp', 'iat', 'sid'],
    clockTolerance: 5,
  }).catch((error: unknown) => {
    // A bad token is the caller's problem. Anything else (Clerk unreachable) is ours.
    if (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout)) {
      throw new AuthError('not_signed_in', 401);
    }
    throw error;
  });

  const { azp, sts, fva, sub, v } = payload;
  // Older token versions have no session status, so we could not see a pending task.
  if (v !== 2) throw new AuthError('not_signed_in', 401);
  if (typeof azp !== 'string' || !options.allowedOrigins.includes(azp)) {
    throw new AuthError('not_signed_in', 401);
  }
  if (sts !== undefined && sts !== 'active') throw new AuthError('session_pending', 403);
  // fva = [minutes since first factor, minutes since second factor]. -1 means never.
  const secondFactorAge: unknown = Array.isArray(fva) ? fva[1] : undefined;
  if (typeof secondFactorAge !== 'number' || secondFactorAge < 0) {
    throw new AuthError('second_factor_required', 403);
  }
  if (!sub) throw new AuthError('not_signed_in', 401);
  return sub;
}

declare module 'express-serve-static-core' {
  interface Locals {
    /** Set only by requireOwner, only from a verified token. */
    clerkUserId?: string;
  }
}

export function requireOwner(options: AuthOptions): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw new AuthError('not_signed_in', 401);
    res.locals.clerkUserId = await verifyOwnerToken(token, options);
    next();
  };
}
