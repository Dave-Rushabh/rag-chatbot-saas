import { withOwner, type Logger, type Pool } from '@rag/shared';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { AuthError, requireOwner, type AuthOptions } from './auth.js';

export interface AppOptions {
  pool: Pool;
  pingRedis: () => Promise<unknown>;
  auth: AuthOptions;
  log: Logger;
}

export function createApp({ pool, pingRedis, auth, log }: AppOptions) {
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
    const clerkUserId = res.locals.clerkUserId;
    if (!clerkUserId) throw new AuthError('not_signed_in', 401);
    const body = await withOwner(pool, clerkUserId, async (client, owner) => {
      const { rows } = await client.query<{ available: number }>(
        `SELECT coalesce(sum(remaining), 0)::int AS available
         FROM credit_batches WHERE expires_at > now()`,
      );
      return { id: owner.id, createdAt: owner.createdAt, credits: rows[0]?.available ?? 0 };
    });
    res.json(body);
  });

  app.use('/v1', v1);

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  const onError: ErrorRequestHandler = (error: unknown, req, res, _next) => {
    if (error instanceof AuthError) {
      res.status(error.status).json({ error: error.code });
      return;
    }
    // The caller gets no details. They can contain SQL or internal addresses.
    log.error({ err: error, method: req.method, path: req.path }, 'request failed');
    res.status(500).json({ error: 'internal_error' });
  };
  app.use(onError);

  return app;
}
