import type { RequestHandler, Response } from 'express';
import { errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { ApiError } from './errors.js';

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
  /** Only these email addresses may use the AI. An empty list means nobody. */
  approvedEmails: string[];
}

export interface OwnerSession {
  clerkUserId: string;
  /** True when the token names a verified email address from the approved list. */
  approved: boolean;
  /** Minutes since the owner last used the second factor. */
  secondFactorAge: number;
}

const notSignedIn = () => new ApiError(401, 'not_signed_in');

export async function verifyOwnerToken(token: string, options: AuthOptions): Promise<OwnerSession> {
  const { payload } = await jwtVerify(token, options.keys, {
    issuer: options.issuer,
    algorithms: ['RS256'],
    requiredClaims: ['sub', 'exp', 'iat', 'sid'],
    clockTolerance: 5,
  }).catch((error: unknown) => {
    // A bad token is the caller's problem. Anything else (Clerk unreachable) is ours.
    if (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout)) {
      throw notSignedIn();
    }
    throw error;
  });

  const { azp, sts, fva, sub, v, email, email_verified: emailVerified } = payload;
  // Older token versions have no session status, so we could not see a pending task.
  if (v !== 2 || !sub) throw notSignedIn();
  if (typeof azp !== 'string' || !options.allowedOrigins.includes(azp)) throw notSignedIn();
  if (sts !== undefined && sts !== 'active') throw new ApiError(403, 'session_pending');
  // fva = [minutes since first factor, minutes since second factor]. -1 means never.
  const secondFactorAge: unknown = Array.isArray(fva) ? fva[1] : undefined;
  if (typeof secondFactorAge !== 'number' || secondFactorAge < 0) {
    throw new ApiError(403, 'second_factor_required');
  }

  // Custom claims from "Customize session token" in Clerk. Missing claims mean not approved.
  const approved =
    emailVerified === true &&
    typeof email === 'string' &&
    options.approvedEmails.includes(email.toLowerCase());
  return { clerkUserId: sub, approved, secondFactorAge };
}

declare module 'express-serve-static-core' {
  interface Locals {
    /** Set only by requireOwner, only from a verified token. */
    session?: OwnerSession;
  }
}

export function requireOwner(options: AuthOptions): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw notSignedIn();
    res.locals.session = await verifyOwnerToken(token, options);
    next();
  };
}

export function sessionOf(res: Response): OwnerSession {
  if (!res.locals.session) throw notSignedIn();
  return res.locals.session;
}

/** The AI and uploads are only for approved owners. */
export const requireApproval: RequestHandler = (_req, res, next) => {
  if (!sessionOf(res).approved) throw new ApiError(403, 'not_approved');
  next();
};

/** For deleting things: the second factor was used in the last 10 minutes. */
export const requireRecentSecondFactor: RequestHandler = (_req, res, next) => {
  if (sessionOf(res).secondFactorAge > 10) throw new ApiError(403, 'verify_again');
  next();
};
