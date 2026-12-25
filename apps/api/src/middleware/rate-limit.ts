import { Request, Response, NextFunction } from 'express';
import { redis, isRedisAvailable } from '../config/redis.js';
import { AppError } from './error-handler.js';

interface MemoryBucket {
  count: number;
  resetAt: number;
}

const memoryBuckets = new Map<string, MemoryBucket>();
const MAX_MEMORY_BUCKETS = 10_000;

// Periodically evict expired in-memory rate-limit buckets to prevent unbounded memory growth
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [k, v] of memoryBuckets.entries()) {
    if (v.resetAt <= now) {
      memoryBuckets.delete(k);
    }
  }
}, 60_000);
cleanupTimer.unref?.();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

/**
 * Checks a sliding-window rate limit for `key`.
 * Uses a Redis sorted set (`ZREMRANGEBYSCORE` + `ZCARD` + `ZADD`) when Redis is ready,
 * and falls back to an in-memory fixed-window bucket bounded by `MAX_MEMORY_BUCKETS` (FIFO eviction)
 * so single-node deployments remain protected without unbounded memory growth.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowSec: number
): Promise<RateLimitResult> {
  const now = Date.now();
  const fullKey = `rl:${key}`;

  if (isRedisAvailable()) {
    try {
      const windowStart = now - windowSec * 1000;
      const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
      const tx = redis.multi();
      tx.zremrangebyscore(fullKey, 0, windowStart);
      tx.zcard(fullKey);
      tx.zadd(fullKey, now, member);
      tx.expire(fullKey, windowSec + 2);
      const res = await tx.exec();
      const countBefore = Number(res?.[1]?.[1] ?? 0);

      if (countBefore >= limit) {
        await redis.zrem(fullKey, member);
        return {
          allowed: false,
          remaining: 0,
          retryAfterSec: windowSec,
        };
      }
      return {
        allowed: true,
        remaining: Math.max(0, limit - countBefore - 1),
        retryAfterSec: 0,
      };
    } catch {
      // Fallback to in-memory window if Redis blips
    }
  }

  const existing = memoryBuckets.get(fullKey);
  if (!existing || existing.resetAt <= now) {
    if (memoryBuckets.size >= MAX_MEMORY_BUCKETS) {
      const oldestKey = memoryBuckets.keys().next().value;
      if (oldestKey) memoryBuckets.delete(oldestKey);
    }
    memoryBuckets.set(fullKey, { count: 1, resetAt: now + windowSec * 1000 });
    return { allowed: true, remaining: limit - 1, retryAfterSec: 0 };
  }
  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  existing.count += 1;
  return { allowed: true, remaining: Math.max(0, limit - existing.count), retryAfterSec: 0 };
}

export function createRateLimiter(options: {
  name: string;
  limit: number;
  windowSec: number;
  keyFn?: (req: Request) => string;
}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const id = options.keyFn ? options.keyFn(req) : req.user?.id || req.ip || 'anon';
    const result = await checkRateLimit(`${options.name}:${id}`, options.limit, options.windowSec);
    res.setHeader('X-RateLimit-Limit', String(options.limit));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      next(
        new AppError(
          429,
          'RATE_LIMITED',
          `Too many requests. Please wait ${result.retryAfterSec}s before trying again.`
        )
      );
      return;
    }
    next();
  };
}

