import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import type { Server } from 'socket.io';
import { allowedOrigins, env } from './config/env.js';
import { logger } from './config/logger.js';
import { checkDatabaseHealth, connectDatabase } from './config/db.js';
import { checkRedisHealth, initRedis } from './config/redis.js';
import { createRateLimiter } from './middleware/rate-limit.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { createMatchesRouter } from './modules/matches/matches.routes.js';
import { createAdminRouter } from './modules/admin/admin.routes.js';

export function createApp(getIO: () => Server | null) {
  const app = express();

  if (env.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    })
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  if (env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger,
        autoLogging: {
          ignore: (req) => req.url === '/api/health' || req.url === '/api/ready',
        },
      })
    );
  }

  const globalLimiter = createRateLimiter({
    name: 'global',
    limit: 180,
    windowSec: 60,
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, data: { status: 'ok', service: 'krikbuzz-api' } });
  });

  app.get('/api/ready', async (_req, res) => {
    const [db, redis] = await Promise.all([checkDatabaseHealth(), checkRedisHealth()]);
    const ready = db;
    res.status(ready ? 200 : 503).json({
      ok: ready,
      data: { database: db, redis },
    });
  });

  app.use('/api', globalLimiter);
  app.use('/api/auth', authRouter);
  app.use('/api/matches', createMatchesRouter(getIO));
  app.use('/api/admin', createAdminRouter(getIO));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

/**
 * Default-exported Express app for Vercel's `@vercel/express` runtime, which
 * auto-loads `apps/api/app.js` compiled from `src/app.ts`.
 * `src/server.ts` and tests continue calling `createApp(getIO)` directly.
 */
const serverlessApp = express();
let serverlessAppInstance: ReturnType<typeof createApp> | null = null;
let serverlessInitPromise: Promise<void> | null = null;

function getServerlessApp() {
  if (!serverlessAppInstance) {
    serverlessAppInstance = createApp(() => null);
  }
  return serverlessAppInstance;
}

function ensureServerlessInit(): Promise<void> {
  if (!serverlessInitPromise) {
    serverlessInitPromise = (async () => {
      await connectDatabase();
      await initRedis();
    })().catch((err) => {
      serverlessInitPromise = null;
      throw err;
    });
  }
  return serverlessInitPromise;
}

serverlessApp.use(async (req, res, next) => {
  const urlPath = (req.url || '').split('?')[0];
  if (urlPath !== '/api/health' && urlPath !== '/api/ready') {
    try {
      await ensureServerlessInit();
    } catch (err) {
      logger.error(
        { err: err instanceof Error ? err.message : String(err) },
        'Serverless database init failed'
      );
      res.status(503).json({
        ok: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Database connection is temporarily unavailable.',
        },
      });
      return;
    }
  }
  getServerlessApp()(req, res, next);
});

export default serverlessApp;

