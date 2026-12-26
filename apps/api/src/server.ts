import http from 'node:http';
import type { Server } from 'socket.io';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { closeDatabase, connectDatabase } from './config/db.js';
import { closeRedis, initRedis } from './config/redis.js';
import { createApp } from './app.js';
import { createSocketServer } from './realtime/socket.js';
import { initBallPubSub } from './realtime/pubsub.js';
import { attachRawWebSocketServer } from './realtime/ws.js';
import { simulator } from './modules/simulator/simulator.service.js';

async function bootstrap() {
  await connectDatabase();

  let io: Server | null = null;
  const app = createApp(() => io);
  const httpServer = http.createServer(app);

  await initRedis();
  await initBallPubSub();

  io = createSocketServer(httpServer);
  const rawWs = attachRawWebSocketServer(httpServer);
  simulator.attachIO(io);

  httpServer.listen(env.PORT, env.HOST, () => {
    logger.info(
      { port: env.PORT, host: env.HOST, env: env.NODE_ENV, wsPath: '/ws' },
      'Krikbuzz Live API listening'
    );
    void simulator.start();
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down Krikbuzz Live API gracefully');
    simulator.stop();
    rawWs.close();
    io?.close();
    httpServer.close(async () => {
      await Promise.allSettled([closeRedis(), closeDatabase()]);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason instanceof Error ? reason.message : String(reason) }, 'Unhandled promise rejection');
  });
  process.on('uncaughtException', (err) => {
    logger.fatal({ err: err.message }, 'Uncaught exception — exiting');
    process.exit(1);
  });
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Failed to start Krikbuzz Live API');
  process.exit(1);
});
