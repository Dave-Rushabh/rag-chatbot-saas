import { createLogger } from '@rag/shared';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createTestDatabase } from '../../../packages/shared/test/database.js';
import { HEARTBEAT_KEY, isAlive, startHeartbeat } from '../src/heartbeat.js';

const redisUrl = process.env['TEST_REDIS_URL'] ?? '';
let db: Awaited<ReturnType<typeof createTestDatabase>>;
let redis: Redis;

beforeAll(async () => {
  if (!redisUrl) throw new Error('Set TEST_REDIS_URL. See "Run the tests" in README.md.');
  db = await createTestDatabase();
  redis = new Redis(redisUrl);
  await redis.del(HEARTBEAT_KEY);
});
afterAll(async () => {
  redis.disconnect();
  await db.drop();
});

test('a job goes through the queue, and the health check fails after the worker stops', async () => {
  expect(await isAlive(redisUrl)).toBe(false);
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const heartbeat = await startHeartbeat({
    connection,
    pool: db.pool,
    log: createLogger('test'),
    everyMs: 200,
    queueName: `test-${crypto.randomUUID()}`,
  });
  await vi.waitFor(async () => {
    expect(await isAlive(redisUrl)).toBe(true);
  }, 10_000);

  await heartbeat.queue.obliterate({ force: true });
  await heartbeat.stop();
  connection.disconnect();
  await vi.waitFor(async () => {
    expect(await isAlive(redisUrl)).toBe(false);
  }, 5_000);
}, 20_000);

test('the health check fails when Redis cannot be reached', async () => {
  expect(await isAlive('redis://127.0.0.1:1')).toBe(false);
});
