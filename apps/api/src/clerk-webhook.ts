import { deleteOwnerOnce, type FileStore, type Logger, type Pool } from '@rag/shared';
import type { RequestHandler } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { ApiError } from './errors.js';

/** Older or newer messages are refused, so a copied message cannot be used much later. */
const MAX_AGE_SECONDS = 300;

/**
 * Checks the signature that Clerk adds to each message (the Svix format):
 * HMAC-SHA256 over "id.timestamp.body", with a secret that only Clerk and this API know.
 */
export function isSignedByClerk(
  body: Buffer,
  headers: { id: string; timestamp: string; signature: string },
  secret: string,
  now = Date.now(),
): boolean {
  if (!/^\d{1,12}$/.test(headers.timestamp)) return false;
  if (Math.abs(now / 1000 - Number(headers.timestamp)) > MAX_AGE_SECONDS) return false;

  const expected = createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64'))
    .update(`${headers.id}.${headers.timestamp}.`)
    .update(body)
    .digest();
  // The header can hold several signatures while a secret is being replaced.
  return headers.signature.split(' ').some((part) => {
    const [version, value = ''] = part.split(',');
    const given = Buffer.from(value, 'base64');
    // timingSafeEqual does not show, through its speed, how much of a guess was right.
    return version === 'v1' && given.length === expected.length && timingSafeEqual(given, expected);
  });
}

const deletedUser = z.object({
  type: z.literal('user.deleted'),
  data: z.object({ id: z.string().min(1) }),
});

/** When an owner deletes their Clerk account, their data here is deleted too. */
export function clerkWebhook(options: {
  pool: Pool;
  files: FileStore;
  log: Logger;
  secret: string;
}): RequestHandler {
  return async (req, res) => {
    const id = req.get('svix-id') ?? '';
    const body: unknown = req.body;
    const headers = {
      id,
      timestamp: req.get('svix-timestamp') ?? '',
      signature: req.get('svix-signature') ?? '',
    };
    if (!id || !Buffer.isBuffer(body) || !isSignedByClerk(body, headers, options.secret)) {
      throw new ApiError(401, 'bad_signature');
    }

    const event = deletedUser.safeParse(JSON.parse(body.toString('utf8')));
    if (event.success) {
      const clerkUserId = event.data.data.id;
      const keys = await deleteOwnerOnce(options.pool, { provider: 'clerk', id }, clerkUserId);
      for (const key of keys) await options.files.remove(key);
      options.log.info({ files: keys.length }, 'owner deleted');
    }
    // Other messages are accepted and ignored. Otherwise Clerk would send them again.
    res.status(204).end();
  };
}
