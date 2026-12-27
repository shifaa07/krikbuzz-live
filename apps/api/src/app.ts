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
import { BallModel, MatchModel } from './models/index.js';
import { simulator } from './modules/simulator/simulator.service.js';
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

  app.use((req, res, next) => {
    const reqHost = req.headers.host || '';
    const sameOrigins = reqHost ? [`https://${reqHost}`, `http://${reqHost}`] : [];
    return cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin) || sameOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })(req, res, next);
  });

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

/**
 * Advances the always-live demo match on demand when running inside Vercel's
 * stateless serverless runtime (where `server.ts`'s `setTimeout` loop does not run).
 * Protected by MongoDB's atomic `SimulatorLockModel` lease and `lastSeq` `$inc`
 * so concurrent polls never duplicate balls.
 */
async function maybeAdvanceDemoMatchServerless(matchId: string): Promise<void> {
  if (matchId !== env.DEMO_MATCH_ID) return;
  try {
    const match = await MatchModel.findById(matchId)
      .select('status cycleNumber simEnabled simIntervalMs lastSeq updatedAt')
      .lean();
    if (!match || !match.simEnabled || match.status === 'PAUSED') return;

    const latestBall = await BallModel.findOne({
      matchId,
      cycleNumber: match.cycleNumber,
    })
      .sort({ seq: -1 })
      .select('createdAt')
      .lean();

    const lastActivityMs = latestBall?.createdAt
      ? new Date(latestBall.createdAt).getTime()
      : 0;
    const elapsedMs = Date.now() - lastActivityMs;

    if (match.status === 'INNINGS_BREAK') {
      if (elapsedMs >= env.SIM_INNINGS_BREAK_MS) {
        await simulator.startSecondInnings(matchId);
      }
      return;
    }

    if (match.status === 'COMPLETED') {
      if (elapsedMs >= env.SIM_INTERMISSION_MS) {
        await simulator.resetMatchCycle(matchId);
      }
      return;
    }

    const minIntervalMs = Math.max(1000, match.simIntervalMs ?? env.SIM_INTERVAL_MS);
    if (elapsedMs >= minIntervalMs) {
      await simulator.tick(matchId);
    }
  } catch (err) {
    logger.debug(
      { err: err instanceof Error ? err.message : String(err), matchId },
      'Serverless demo tick skipped'
    );
  }
}

serverlessApp.use(async (req, res, next) => {
  const urlPath = (req.url || '').split('?')[0];
  if (urlPath !== '/api/health' && urlPath !== '/api/ready') {
    try {
      await ensureServerlessInit();
      if (req.method === 'GET') {
        const matchRoute = /^\/api\/matches\/([^/]+)(?:\/balls)?\/?$/.exec(urlPath);
        if (matchRoute) {
          await maybeAdvanceDemoMatchServerless(decodeURIComponent(matchRoute[1]));
        }
      }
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

