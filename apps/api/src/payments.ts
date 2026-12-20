import { withOwner, type Logger, type Pool } from '@rag/shared';
import type { RequestHandler } from 'express';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { ApiError } from './errors.js';

export interface PaidOrder {
  messageId: string;
  orderId: string;
  paidPaise: number;
}

export interface PaymentProvider {
  readonly name: 'fake' | 'razorpay';
  /** Returns the provider's number, and the page where the owner pays (if there is one). */
  createOrder(input: {
    paymentId: string;
    pricePaise: number;
    description: string;
  }): Promise<{ orderId: string; url: string | null }>;
  /**
   * Checks the signature on the exact bytes. Throws when it is wrong. Returns null for a real
   * message that is not about a finished payment.
   */
  readMessage(body: Buffer, headers: { signature: string; messageId: string }): PaidOrder | null;
}

function checkSignature(body: Buffer, signature: string, secret: string) {
  const expected = createHmac('sha256', secret).update(body).digest();
  const given = Buffer.from(/^[0-9a-f]{64}$/.test(signature) ? signature : '', 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new ApiError(401, 'bad_signature');
  }
}

/**
 * For the demo: no money and no account. It uses the same signed message and the same steps as
 * a real provider, so the important code is really exercised.
 */
export class FakePayments implements PaymentProvider {
  readonly name = 'fake';
  private readonly secret = randomBytes(32).toString('hex'); // new at every start, never leaves

  createOrder() {
    return Promise.resolve({ orderId: `fake_${randomUUID()}`, url: null });
  }

  /** What a provider would send after the owner has paid. */
  messageFor(orderId: string, paidPaise: number) {
    const body = Buffer.from(JSON.stringify({ orderId, paidPaise }));
    const signature = createHmac('sha256', this.secret).update(body).digest('hex');
    return { body, headers: { signature, messageId: `fake_${randomUUID()}` } };
  }

  readMessage(body: Buffer, headers: { signature: string; messageId: string }): PaidOrder {
    checkSignature(body, headers.signature, this.secret);
    const schema = z.object({ orderId: z.string(), paidPaise: z.int() });
    return { messageId: headers.messageId, ...schema.parse(JSON.parse(body.toString('utf8'))) };
  }
}

const paidLink = z.object({
  event: z.literal('payment_link.paid'),
  payload: z.object({
    payment_link: z.object({
      entity: z.object({
        id: z.string().min(1),
        amount_paid: z.int(),
        currency: z.literal('INR'),
        status: z.literal('paid'),
      }),
    }),
  }),
});

/**
 * Razorpay Payment Links, in TEST mode only. The owner pays on Razorpay's own page, so no
 * payment script runs on our dashboard and no card number ever reaches us.
 */
export class RazorpayPayments implements PaymentProvider {
  readonly name = 'razorpay';

  constructor(
    private readonly keys: { id: string; secret: string; webhookSecret: string },
    private readonly returnUrl: string,
    private readonly apiUrl = 'https://api.razorpay.com',
  ) {
    if (!keys.id.startsWith('rzp_test_')) throw new Error('Only Razorpay test keys are allowed');
  }

  async createOrder(input: { paymentId: string; pricePaise: number; description: string }) {
    const login = Buffer.from(`${this.keys.id}:${this.keys.secret}`).toString('base64');
    const response = await fetch(new URL('/v1/payment_links', this.apiUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Basic ${login}` },
      body: JSON.stringify({
        amount: input.pricePaise,
        currency: 'INR',
        accept_partial: false,
        description: input.description,
        reference_id: input.paymentId,
        callback_url: this.returnUrl,
        callback_method: 'get',
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Razorpay answered with status ${response.status}`);
    const link = z
      .object({ id: z.string().min(1), short_url: z.url({ protocol: /^https$/ }) })
      .parse(await response.json());
    return { orderId: link.id, url: link.short_url };
  }

  readMessage(body: Buffer, headers: { signature: string; messageId: string }): PaidOrder | null {
    checkSignature(body, headers.signature, this.keys.webhookSecret);
    if (!headers.messageId) throw new ApiError(400, 'bad_request');
    const message = paidLink.safeParse(JSON.parse(body.toString('utf8')));
    if (!message.success) return null;
    const { id, amount_paid: paidPaise } = message.data.payload.payment_link.entity;
    return { messageId: headers.messageId, orderId: id, paidPaise };
  }
}

export interface PaymentServices {
  pool: Pool;
  payments: PaymentProvider;
  log: Logger;
}

export async function startPayment(
  { pool, payments }: PaymentServices,
  clerkUserId: string,
  planId: string,
) {
  const payment = await withOwner(pool, clerkUserId, async (client) => {
    const { rows } = await client.query<{ id: string; pricePaise: number; plan: string }>(
      `SELECT payment_id AS id, price_paise AS "pricePaise", plan_name AS plan
       FROM start_payment($1, $2)`,
      [planId, payments.name],
    );
    return rows[0];
  });
  if (!payment) throw new ApiError(400, 'bad_plan');
  const order = await payments.createOrder({
    paymentId: payment.id,
    pricePaise: payment.pricePaise,
    description: `${payment.plan} plan (test)`,
  });
  await withOwner(pool, clerkUserId, (client) =>
    client.query('SELECT set_payment_order($1, $2)', [payment.id, order.orderId]),
  );
  return { paymentId: payment.id, url: order.url };
}

/** Gives the credits, at most once. Used by the webhook and by the fake provider. */
export async function confirmPayment({ pool, payments, log }: PaymentServices, paid: PaidOrder) {
  const { rows } = await pool.query<{ result: string }>(
    'SELECT confirm_payment($1, $2, $3, $4) AS result',
    [payments.name, paid.messageId, paid.orderId, paid.paidPaise],
  );
  const result = rows[0]?.result ?? 'unknown';
  if (result === 'confirmed' || result === 'repeated') log.info({ result }, 'payment message');
  else log.warn({ result, orderId: paid.orderId }, 'payment message without effect');
  return result;
}

/** Only with the fake provider: acts as if the owner had paid. */
export async function payWithFake(
  services: PaymentServices,
  clerkUserId: string,
  paymentId: string,
): Promise<void> {
  const { pool, payments } = services;
  if (!(payments instanceof FakePayments)) throw new ApiError(404, 'not_found');
  const order = await withOwner(pool, clerkUserId, async (client) => {
    const { rows } = await client.query<{ orderId: string; pricePaise: number }>(
      `SELECT order_id AS "orderId", price_paise AS "pricePaise" FROM payments
       WHERE id = $1 AND order_id IS NOT NULL`,
      [paymentId],
    );
    return rows[0];
  });
  if (!order) throw new ApiError(404, 'not_found');
  const { body, headers } = payments.messageFor(order.orderId, order.pricePaise);
  await confirmPayment(services, payments.readMessage(body, headers));
}

export function paymentWebhook(services: PaymentServices): RequestHandler {
  return async (req, res) => {
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body)) throw new ApiError(401, 'bad_signature');
    const paid = services.payments.readMessage(body, {
      signature: req.get('x-razorpay-signature') ?? '',
      messageId: (req.get('x-razorpay-event-id') ?? '').slice(0, 200),
    });
    if (paid) await confirmPayment(services, paid);
    res.status(204).end();
  };
}
