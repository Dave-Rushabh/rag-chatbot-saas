import type { Logger, Pool } from '@rag/shared';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';

export const HEARTBEAT_KEY = 'worker:heartbeat';

export interface HeartbeatOptions {
  connection: Redis;
  pool: Pool;
  log: Logger;
  everyMs?: number;
  queueName?: string;
}

/**
 * Every few seconds a job goes through the queue, checks the database and writes a key that
 * expires. If the queue, the database or the worker stops, the key disappears and the Docker
 * health check fails.
 */
export async function startHeartbeat(options: HeartbeatOptions) {
  const { connection, pool, log, everyMs = 10_000, queueName = 'system' } = options;
  const worker = new Worker(
    queueName,
    async (job) => {
      if (job.name === 'cleanup') {
        await pool.query('SELECT delete_old_conversations()');
        return;
      }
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

  // Questions and messages of visitors are kept for 30 days.
  await queue.upsertJobScheduler(
    'cleanup',
    { every: 3_600_000 },
    { name: 'cleanup', opts: { removeOnComplete: true, removeOnFail: 10 } },
  );

  return {
    queue,
    async stop() {
      await worker.close(); // lets a running job finish
      await queue.close();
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
