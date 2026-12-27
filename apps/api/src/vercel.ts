import type { Request, Response } from 'express';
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

const expressApp = createApp(() => null);

/**
 * Vercel serverless entrypoint wrapping the Express app without starting the
 * background simulator or calling `listen()`. Keeps `src/server.ts` intact for
 * persistent container hosts (Railway, Docker, and local development).
 */
export default async function handler(req: Request, res: Response): Promise<void> {
  const urlPath = (req.url || '').split('?')[0];
  if (urlPath === '/api/health' || urlPath === '/api/ready') {
    expressApp(req, res);
    return;
  }

  try {
    await ensureInitialized();
  } catch {
    res.status(503).json({
      ok: false,
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connection is temporarily unavailable',
      },
    });
    return;
  }

  expressApp(req, res);
}
