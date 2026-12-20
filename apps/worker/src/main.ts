import {
  createLogger,
  createModels,
  createPool,
  EnvError,
  LocalFileStore,
  modelEnv,
  readEnv,
} from '@rag/shared';
import { Redis } from 'ioredis';
import { z } from 'zod';
import { startDocumentWorker } from './document-worker.js';
import { startHeartbeat } from './heartbeat.js';

const log = createLogger('worker');
try {
  const env = readEnv(
    modelEnv.extend({ DATABASE_URL: z.url(), REDIS_URL: z.url(), FILES_DIR: z.string() }),
  );
  const pool = createPool(env.DATABASE_URL);
  pool.on('error', (error) => {
    log.error({ err: error }, 'idle database connection failed');
  });
  // BullMQ needs "null" here: a worker waits for Redis instead of giving up.
  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  connection.on('error', (error: Error) => {
    log.error({ err: error }, 'redis connection failed');
  });

  const { embedder } = createModels(env);
  const files = new LocalFileStore(env.FILES_DIR);
  const documents = startDocumentWorker({ pool, connection, files, embedder, log });
  const heartbeat = await startHeartbeat({ pool, connection, log });
  log.info({ embedder: embedder.name }, 'worker started');

  const stop = async () => {
    log.info('worker stopping');
    await Promise.all([documents.close(), heartbeat.stop()]);
    await pool.end();
    connection.disconnect();
    process.exit(0);
  };
  process.once('SIGTERM', () => void stop());
  process.once('SIGINT', () => void stop());
} catch (error) {
  if (error instanceof EnvError) console.error(error.message);
  else log.fatal({ err: error }, 'worker could not start');
  process.exit(1);
}
