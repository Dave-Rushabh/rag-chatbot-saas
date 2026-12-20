import { createLogger, createPool, EnvError, readEnv } from '@rag/shared';
import { Redis } from 'ioredis';
import { createRemoteJWKSet } from 'jose';
import { createApp } from './app.js';
import { apiEnv } from './env.js';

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

  const app = createApp({
    pool,
    pingRedis: () => redis.ping(),
    log,
    auth: {
      issuer,
      allowedOrigins: [env.APP_ORIGIN],
      keys: createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer)),
    },
  });
  const server = app.listen(env.PORT, () => {
    log.info({ port: env.PORT }, 'api started');
  });

  const stop = () => {
    log.info('api stopping');
    server.close(() => {
      void Promise.allSettled([pool.end(), redis.quit()]).then(() => process.exit(0));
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
