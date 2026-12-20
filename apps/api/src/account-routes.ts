import express, { type Router } from 'express';
import { z } from 'zod';
import { requireApproval, requireRecentSecondFactor, sessionOf } from './auth.js';
import { readCredits } from './credits.js';
import { ApiError } from './errors.js';
import {
  answerReply,
  closeReply,
  deleteBlockedSite,
  deleteMessage,
  deleteOwnAnswer,
  readInbox,
} from './inbox.js';
import { payWithFake, startPayment, type PaymentServices } from './payments.js';
import type { RateLimiter } from './rate-limit.js';
import { idOf } from './request.js';
import type { Embedder } from '@rag/shared';

const json = express.json({ limit: '8kb' });

/** Credits, payments and the inbox. Added to /v1, so they already need sign-in. */
export function addAccountRoutes(
  v1: Router,
  options: PaymentServices & { embedder: Embedder; limit: RateLimiter },
) {
  const { pool, payments, limit } = options;

  v1.get('/credits', async (_req, res) => {
    const credits = await readCredits(pool, sessionOf(res).clerkUserId);
    res.json({ ...credits, provider: payments.name });
  });

  v1.post('/payments', requireApproval, requireRecentSecondFactor, json, async (req, res) => {
    const body = z.strictObject({ plan: z.string().max(50) }).safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'bad_plan');
    const { clerkUserId } = sessionOf(res);
    if (!(await limit(`pay:${clerkUserId}`, 10, 3600))) throw new ApiError(429, 'slow_down');
    res.json(await startPayment(options, clerkUserId, body.data.plan));
  });

  v1.post(
    '/payments/:id/pay-fake',
    requireApproval,
    requireRecentSecondFactor,
    async (req, res) => {
      await payWithFake(options, sessionOf(res).clerkUserId, idOf(req));
      res.status(204).end();
    },
  );

  v1.get('/inbox', async (_req, res) => {
    res.json(await readInbox(pool, sessionOf(res).clerkUserId));
  });
  v1.post('/inbox/replies/:id/answer', requireApproval, json, async (req, res) => {
    const body = z.strictObject({ answer: z.string().trim().min(1).max(1000) }).safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'bad_answer');
    await answerReply(options, sessionOf(res).clerkUserId, idOf(req), body.data.answer);
    res.status(204).end();
  });
  for (const [path, action] of [
    ['/inbox/replies/:id', closeReply],
    ['/inbox/messages/:id', deleteMessage],
    ['/inbox/answers/:id', deleteOwnAnswer],
    ['/inbox/blocked/:id', deleteBlockedSite],
  ] as const) {
    v1.delete(path, async (req, res) => {
      await action(pool, sessionOf(res).clerkUserId, idOf(req));
      res.status(204).end();
    });
  }
}
