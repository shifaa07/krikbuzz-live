import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import type { Server } from 'socket.io';
import { allowedOrigins, env } from './config/env.js';
import { logger } from './config/logger.js';
import { checkDatabaseHealth } from './config/db.js';
import { checkRedisHealth } from './config/redis.js';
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

