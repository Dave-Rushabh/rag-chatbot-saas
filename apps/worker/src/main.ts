import { createLogger, EnvError, readEnv } from '@rag/shared';
import { z } from 'zod';
import { startHeartbeat } from './heartbeat.js';

const log = createLogger('worker');
try {
  const env = readEnv(z.object({ DATABASE_URL: z.url(), REDIS_URL: z.url() }));
  const heartbeat = await startHeartbeat({
    redisUrl: env.REDIS_URL,
    databaseUrl: env.DATABASE_URL,
    log,
  });
  log.info('worker started');

  const stop = () => {
    log.info('worker stopping');
    void heartbeat.stop().then(() => process.exit(0));
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
} catch (error) {
  if (error instanceof EnvError) console.error(error.message);
  else log.fatal({ err: error }, 'worker could not start');
  process.exit(1);
}
