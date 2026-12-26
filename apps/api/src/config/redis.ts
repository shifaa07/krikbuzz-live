import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

/**
 * Creates a lazy-connecting Redis client with exponential backoff capped at 10 retries.
 * Returning `null` stops reconnection attempts so local single-node runs do not spin forever.
 */
function createRedisClient(label: string): Redis {
  const client = new Redis(env.REDIS_URL || 'redis://127.0.0.1:6379', {
    maxRetriesPerRequest: 2,
    connectTimeout: 5000,
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy(times) {
      if (!env.REDIS_URL || times > 5) return null;
      return Math.min(times * 250, 3000);
    },
  });

  client.on('connect', () => logger.info({ redis: label }, 'Redis connected'));
  client.on('error', (err) => {
    if (env.REDIS_URL) {
      logger.warn({ redis: label, err: err.message }, 'Redis connection error');
    }
  });
  return client;
}

export const redis = createRedisClient('main');
export const redisPub = createRedisClient('pub');
export const redisSub = createRedisClient('sub');

let redisAvailable = false;

/**
 * Connects optional Redis clients (`main`, `pub`, `sub`) when `REDIS_URL` is configured.
 * If omitted or unreachable, returns `false` and the API continues in single-instance fallback mode.
 */
export async function initRedis(): Promise<boolean> {
  if (!env.REDIS_URL) {
    redisAvailable = false;
    logger.info('REDIS_URL not configured — running in single-instance mode without Redis');
    return false;
  }

  try {
    await Promise.all([redis.connect(), redisPub.connect(), redisSub.connect()]);
    await redis.ping();
    redisAvailable = true;
    return true;
  } catch (err) {
    redisAvailable = false;
    redis.disconnect(false);
    redisPub.disconnect(false);
    redisSub.disconnect(false);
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
  const clients = [redis, redisPub, redisSub];
  await Promise.allSettled(
    clients.map((c) => {
      if (c.status === 'ready' || c.status === 'connect') {
        return c.quit();
      }
      c.disconnect(false);
      return Promise.resolve();
    })
  );
}

