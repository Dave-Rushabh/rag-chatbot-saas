import { modelEnv } from '@rag/shared';
import { z } from 'zod';

/**
 * A Clerk publishable key contains the address of the Clerk instance:
 * "pk_test_" + base64("example.clerk.accounts.dev$"). Reading the issuer from it means
 * there is one setting less to get wrong.
 */
export function issuerFromPublishableKey(key: string): string | null {
  const encoded = /^pk_test_([A-Za-z0-9+/=_-]+)$/.exec(key)?.[1];
  const host = encoded ? Buffer.from(encoded, 'base64').toString('utf8') : '';
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.clerk\.accounts\.dev\$$/.test(host)
    ? `https://${host.slice(0, -1)}`
    : null;
}

const origin = z.string().refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  const local = url.hostname === 'localhost';
  return url.origin === value && (url.protocol === 'https:' || (url.protocol === 'http:' && local));
}, 'must be an exact https origin, or http://localhost with a port');

/** Values with commas between them. */
const list = z
  .string()
  .default('')
  .transform((text) =>
    text
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  );

const razorpay = z.object({
  PAYMENT_PROVIDER: z.literal('razorpay'),
  RAZORPAY_KEY_ID: z.string().startsWith('rzp_test_', 'must be a test key (rzp_test_...)'),
  RAZORPAY_KEY_SECRET: z.string().min(1),
  RAZORPAY_WEBHOOK_SECRET: z.string().min(16),
});

/** The fake provider needs no keys. Razorpay works with test keys only. */
export const paymentEnv = z.discriminatedUnion('PAYMENT_PROVIDER', [
  z.object({ PAYMENT_PROVIDER: z.literal('fake') }),
  razorpay,
]);

export const apiEnv = modelEnv.extend({
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  PORT: z.coerce.number().int().default(4000),
  APP_ORIGIN: origin,
  FILES_DIR: z.string(),
  CLERK_WEBHOOK_SECRET: z
    .string()
    .regex(/^whsec_[A-Za-z0-9+/=]{24,}$/, 'must start with whsec_')
    .optional(),
  /** Who may use the AI. Empty means nobody. */
  APPROVED_EMAILS: list,
  /** Websites of our own demo page. They need no proof of control. Empty in production. */
  DEV_SITES: list.pipe(z.array(origin)),
  /** Signs the tokens of website visitors. */
  VISITOR_TOKEN_SECRET: z.string().min(32),
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z
    .string({ error: 'is missing. See "Set up Clerk" in README.md' })
    .transform((key, context) => {
      const issuer = issuerFromPublishableKey(key);
      if (issuer) return issuer;
      context.addIssue({
        code: 'custom',
        message: 'must be the publishable key of a Clerk development instance (pk_test_...)',
      });
      return z.NEVER;
    }),
});
