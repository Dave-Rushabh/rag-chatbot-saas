import { LIMITS, withOwner, type Logger } from '@rag/shared';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { answerInChat, type AnswerServices } from './answer.js';
import {
  requireApproval,
  requireOwner,
  requireRecentSecondFactor,
  sessionOf,
  type AuthOptions,
} from './auth.js';
import {
  addDocument,
  cleanTitle,
  deleteDocument,
  getBotId,
  listDocuments,
  type DocumentServices,
} from './documents.js';
import { ApiError } from './errors.js';
import { addAccountRoutes } from './account-routes.js';
import { grantFreeCredits } from './credits.js';
import { paymentWebhook, type PaymentServices } from './payments.js';
import { clerkWebhook } from './clerk-webhook.js';
import { questionBody } from './questions.js';
import type { VisitorServices } from './visitor.js';
import { addOwnerWidgetRoutes, createVisitorRouter } from './widget-routes.js';
import type { SiteServices } from './widget-settings.js';
import type { RateLimiter } from './rate-limit.js';

export interface AppOptions
  extends DocumentServices, AnswerServices, SiteServices, VisitorServices, PaymentServices {
  /** Without it, the webhook address answers 404. */
  clerkWebhookSecret?: string | undefined;
  pingRedis: () => Promise<unknown>;
  auth: AuthOptions;
  limit: RateLimiter;
  log: Logger;
}

export function createApp(options: AppOptions) {
  const { pool, pingRedis, auth, limit, log } = options;
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  // No CORS headers on purpose: browsers never call this API directly. The dashboard's
  // server calls it. The widget gets its own routes, with its own rules, in stage 3.

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/health/ready', async (_req, res) => {
    const [database, redis] = await Promise.allSettled([pool.query('SELECT 1'), pingRedis()]);
    const checks = {
      database: database.status === 'fulfilled' ? 'ok' : 'down',
      redis: redis.status === 'fulfilled' ? 'ok' : 'down',
    };
    const ready = Object.values(checks).every((check) => check === 'ok');
    res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'down', checks });
  });

  // Everything under /v1 needs a signed-in owner. New routes are protected by default.
  const v1 = express.Router();
  v1.use(requireOwner(auth));
  v1.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  v1.get('/me', async (_req, res) => {
    const session = sessionOf(res);
    const body = await withOwner(pool, session.clerkUserId, async (client, owner) => {
      if (session.approved) await grantFreeCredits(client);
      const { rows } = await client.query<{ available: number }>(
        `SELECT coalesce(sum(remaining), 0)::int AS available
         FROM credit_batches WHERE expires_at > now()`,
      );
      return { id: owner.id, createdAt: owner.createdAt, credits: rows[0]?.available ?? 0 };
    });
    res.json({ ...body, approved: session.approved, model: options.model.name });
  });

  v1.get('/documents', async (_req, res) => {
    res.json({ documents: await listDocuments(pool, sessionOf(res).clerkUserId) });
  });

  v1.post(
    '/documents',
    requireApproval,
    // Counted before the file is read, so a refused upload costs almost nothing.
    async (_req, res, next) => {
      const key = `upload:${sessionOf(res).clerkUserId}`;
      if (!(await limit(key, LIMITS.uploadsPerHour, 3600))) throw new ApiError(429, 'slow_down');
      next();
    },
    express.raw({ type: 'application/pdf', limit: LIMITS.fileBytes, inflate: false }),
    async (req, res) => {
      const data: unknown = req.body;
      if (!Buffer.isBuffer(data)) throw new ApiError(415, 'not_a_pdf');
      const title = cleanTitle(req.get('x-file-name'));
      const document = await addDocument(options, sessionOf(res).clerkUserId, { title, data });
      res.status(202).json(document);
    },
  );

  // An owner who is no longer approved can still delete their data.
  v1.delete('/documents/:id', requireRecentSecondFactor, async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success) throw new ApiError(404, 'not_found');
    await deleteDocument(options, sessionOf(res).clerkUserId, id.data);
    res.status(204).end();
  });

  v1.post('/questions', requireApproval, express.json({ limit: '32kb' }), async (req, res) => {
    const body = questionBody.safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'bad_question');
    const { clerkUserId } = sessionOf(res);
    const allowed =
      (await limit(`ask:${clerkUserId}`, LIMITS.questionsPerMinute, 60)) &&
      (await limit(`ask:${clerkUserId}`, LIMITS.questionsPerDay, 86_400));
    if (!allowed) throw new ApiError(429, 'slow_down');

    const bot = await withOwner(pool, clerkUserId, async (client, owner) => ({
      ownerId: owner.id,
      botId: await getBotId(client, owner.id),
    }));
    const { answer, sources, searchedFor, english } = await answerInChat(options, {
      ...bot,
      ...body.data,
    });
    res.json({
      answer,
      searchedFor,
      english,
      sources: sources.map(({ title, page, text }) => ({ title, page, text })),
    });
  });

  addOwnerWidgetRoutes(v1, options);
  addAccountRoutes(v1, options);
  app.use('/v1', v1);
  app.use(createVisitorRouter(options));

  // Not signed in with a token: these messages carry a signature.
  const signed = express.raw({ type: 'application/json', limit: '256kb', inflate: false });
  if (options.payments.name === 'razorpay') {
    app.post('/webhooks/razorpay', signed, paymentWebhook(options));
  }
  if (options.clerkWebhookSecret) {
    app.post(
      '/webhooks/clerk',
      signed,
      clerkWebhook({ ...options, secret: options.clerkWebhookSecret }),
    );
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  const onError: ErrorRequestHandler = (error: unknown, req, res, _next) => {
    if (error instanceof ApiError) {
      res.status(error.status).json({ error: error.code });
      return;
    }
    // Express reports a body that is too large or broken with its own 4xx error.
    const status = z.object({ status: z.int().min(400).max(499) }).safeParse(error);
    if (status.success) {
      const code = status.data.status === 413 ? 'too_large' : 'bad_request';
      res.status(status.data.status).json({ error: code });
      return;
    }
    // The caller gets no details. They can contain SQL or internal addresses.
    log.error({ err: error, method: req.method, path: req.path }, 'request failed');
    res.status(500).json({ error: 'internal_error' });
  };
  app.use(onError);

  return app;
}
