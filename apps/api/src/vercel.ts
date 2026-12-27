import express from 'express';
import { connectDatabase } from './config/db.js';
import { initRedis } from './config/redis.js';
import { createApp } from './app.js';

let initPromise: Promise<void> | null = null;

function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await connectDatabase();
      await initRedis();
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

/**
 * Vercel serverless Express entrypoint.
 * Wraps `createApp(() => null)` with lazy cached DB/Redis initialization while
 * keeping `src/server.ts` untouched for persistent hosts (Railway, Docker, local).
 */
const app = express();
const expressApp = createApp(() => null);

app.use(async (req, res, next) => {
  const urlPath = (req.url || '').split('?')[0];
  if (urlPath === '/api/health' || urlPath === '/api/ready') {
    next();
    return;
  }

  try {
    await ensureInitialized();
    next();
  } catch {
    res.status(503).json({
      ok: false,
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connection is temporarily unavailable',
      },
    });
  }
});

app.use(expressApp);

export default app;
