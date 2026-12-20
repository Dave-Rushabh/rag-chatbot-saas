import type { Redis } from 'ioredis';

/** Returns false when the key was used more than `max` times in the time window. */
export type RateLimiter = (key: string, max: number, windowSeconds: number) => Promise<boolean>;

/**
 * Counts uses in Redis. The counter and its expiry are set in one step, so a counter can
 * never stay for ever. If Redis is down this throws, and the request is refused.
 */
export function createRateLimiter(redis: Redis): RateLimiter {
  return async (key, max, windowSeconds) => {
    const name = `limit:${key}:${windowSeconds}`;
    const results = await redis.multi().set(name, 0, 'EX', windowSeconds, 'NX').incr(name).exec();
    const count = results?.[1]?.[1];
    if (typeof count !== 'number') throw new Error('Rate limit could not be checked');
    return count <= max;
  };
}
