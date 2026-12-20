import {
  createLogger,
  createModels,
  createPool,
  DOCUMENT_QUEUE,
  EnvError,
  LocalFileStore,
  PgVectorStore,
  readEnv,
  type DocumentJob,
} from '@rag/shared';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { createRemoteJWKSet } from 'jose';
import { createApp } from './app.js';
import { apiEnv, paymentEnv } from './env.js';
import { FakePayments, RazorpayPayments } from './payments.js';
import { createRateLimiter } from './rate-limit.js';

const log = createLogger('api');

function start() {
  const env = readEnv(apiEnv);
  const issuer = env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  const pool = createPool(env.DATABASE_URL);
  pool.on('error', (error) => {
    log.error({ err: error }, 'idle database connection failed');
  });
  const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, commandTimeout: 2_000 });
  redis.on('error', (error: Error) => {
    log.error({ err: error }, 'redis connection failed');
  });
  const documents = new Queue<DocumentJob>(DOCUMENT_QUEUE, { connection: redis });
  documents.on('error', (error) => {
    log.error({ err: error }, 'queue error');
  });

  const pay = readEnv(paymentEnv, {
    ...process.env,
    PAYMENT_PROVIDER: process.env['PAYMENT_PROVIDER'] || 'fake',
  });
  const payments =
    pay.PAYMENT_PROVIDER === 'fake'
      ? new FakePayments()
      : new RazorpayPayments(
          {
            id: pay.RAZORPAY_KEY_ID,
            secret: pay.RAZORPAY_KEY_SECRET,
            webhookSecret: pay.RAZORPAY_WEBHOOK_SECRET,
          },
          `${env.APP_ORIGIN}/dashboard`,
        );

  const { model, embedder } = createModels(env);
  if (env.APPROVED_EMAILS.length === 0) {
    log.warn('APPROVED_EMAILS is empty, so nobody can upload documents or ask questions');
  }
  const app = createApp({
    pool,
    pingRedis: () => redis.ping(),
    limit: createRateLimiter(redis),
    files: new LocalFileStore(env.FILES_DIR),
    store: new PgVectorStore(pool),
    model,
    embedder,
    log,
    clerkWebhookSecret: env.CLERK_WEBHOOK_SECRET,
    devSites: env.DEV_SITES,
    payments,
    tokenSecret: new TextEncoder().encode(env.VISITOR_TOKEN_SECRET),
    queue: {
      add: async (job) => {
        await documents.add('process', job, {
          jobId: job.versionId, // the same version is never queued twice
          attempts: 6,
          backoff: { type: 'exponential', delay: 5_000 },
          removeOnComplete: true,
          removeOnFail: 100, // the worker needs the job to mark a crashed document as failed
        });
      },
    },
    auth: {
      issuer,
      allowedOrigins: [env.APP_ORIGIN],
      approvedEmails: env.APPROVED_EMAILS,
      keys: createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer)),
    },
  });
  const server = app.listen(env.PORT, () => {
    log.info({ port: env.PORT, model: model.name }, 'api started');
  });

  const stop = () => {
    log.info('api stopping');
    server.close(() => {
      void Promise.allSettled([pool.end(), documents.close()]).then(() => {
        redis.disconnect();
        process.exit(0);
      });
    });
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

try {
  start();
} catch (error) {
  if (error instanceof EnvError) console.error(error.message);
  else log.fatal({ err: error }, 'api could not start');
  process.exit(1);
}
