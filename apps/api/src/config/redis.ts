import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

/**
 * Creates a lazy-connecting Redis client with exponential backoff capped at 10 retries.
 * Returning `null` stops reconnection attempts so local single-node runs do not spin forever.
 */
function createRedisClient(label: string): Redis {
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy(times) {
      if (times > 10) return null;
      return Math.min(times * 250, 3000);
    },
  });

  client.on('connect', () => logger.info({ redis: label }, 'Redis connected'));
  client.on('error', (err) => logger.warn({ redis: label, err: err.message }, 'Redis connection error'));
  return client;
}

export const redis = createRedisClient('main');
export const redisPub = createRedisClient('pub');
export const redisSub = createRedisClient('sub');

let redisAvailable = false;

/**
 * Connects optional Redis clients (`main`, `pub`, `sub`).
 * If Redis is unavailable, returns `false` and the API continues in single-instance fallback mode.
 */
export async function initRedis(): Promise<boolean> {
  try {
    await Promise.all([redis.connect(), redisPub.connect(), redisSub.connect()]);
    await redis.ping();
    redisAvailable = true;
    return true;
  } catch (err) {
    redisAvailable = false;
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Redis unavailable — continuing with degraded single-node fallbacks'
    );
    return false;
  }
}

export function isRedisAvailable(): boolean {
  return redisAvailable && redis.status === 'ready';
}

export async function checkRedisHealth(): Promise<boolean> {
  if (redis.status !== 'ready') return false;
  try {
    const res = await redis.ping();
    return res === 'PONG';
  } catch {
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  await Promise.allSettled([redis.quit(), redisPub.quit(), redisSub.quit()]);
}

