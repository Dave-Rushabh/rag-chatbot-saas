import { createPool, type Logger } from '@rag/shared';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';

export const HEARTBEAT_KEY = 'worker:heartbeat';

export interface HeartbeatOptions {
  redisUrl: string;
  databaseUrl: string;
  log: Logger;
  everyMs?: number;
  queueName?: string;
}

/**
 * The only job in stage 0. Every few seconds a job goes through the queue, checks the
 * database and writes a key that expires. If the queue, the database or the worker
 * stops, the key disappears and the Docker health check fails.
 * Stage 1 adds the job that reads PDFs.
 */
export async function startHeartbeat(options: HeartbeatOptions) {
  const { redisUrl, databaseUrl, log, everyMs = 10_000, queueName = 'system' } = options;
  const pool = createPool(databaseUrl);
  pool.on('error', (error) => {
    log.error({ err: error }, 'idle database connection failed');
  });
  // BullMQ needs "null" here: a worker waits for Redis instead of giving up.
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  connection.on('error', (error: Error) => {
    log.error({ err: error }, 'redis connection failed');
  });

  const worker = new Worker(
    queueName,
    async () => {
      await pool.query('SELECT 1');
      await connection.set(HEARTBEAT_KEY, new Date().toISOString(), 'PX', everyMs * 3);
    },
    { connection },
  );
  worker.on('failed', (_job, error) => {
    log.error({ err: error }, 'heartbeat failed');
  });
  worker.on('error', (error) => {
    log.error({ err: error }, 'worker error');
  });

  const queue = new Queue(queueName, { connection });
  await queue.upsertJobScheduler(
    'heartbeat',
    { every: everyMs },
    { name: 'heartbeat', opts: { removeOnComplete: true, removeOnFail: 10 } },
  );

  return {
    queue,
    async stop() {
      await worker.close(); // lets a running job finish
      await queue.close();
      await pool.end();
      connection.disconnect();
    },
  };
}

export async function isAlive(redisUrl: string): Promise<boolean> {
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 1, retryStrategy: () => null });
  redis.on('error', () => undefined); // a failed connection also fails the call below
  try {
    return (await redis.exists(HEARTBEAT_KEY)) === 1;
  } catch {
    return false;
  } finally {
    redis.disconnect();
  }
}
