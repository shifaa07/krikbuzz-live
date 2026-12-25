import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import {
  chatSendSocketSchema,
  matchJoinSchema,
  matchReplaySchema,
  SOCKET_EVENTS,
  type MatchReplayBatchEvent,
} from '@krikbuzz/shared';
import { allowedOrigins } from '../config/env.js';
import { logger } from '../config/logger.js';
import { isRedisAvailable, redis, redisPub, redisSub } from '../config/redis.js';
import { verifyAccessToken, type AuthUser } from '../middleware/auth.js';
import { buildMatchSnapshot, getReplayBalls } from '../modules/matches/matches.service.js';
import { processAndStoreChatMessage } from '../modules/chat/chat.service.js';
import { publishRealtimeEvent } from './pubsub.js';

declare module 'socket.io' {
  interface SocketData {
    user?: AuthUser;
    joinedMatches?: Set<string>;
  }
}

export function createSocketServer(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    pingInterval: 20000,
    pingTimeout: 15000,
  });

  if (isRedisAvailable()) {
    io.adapter(createAdapter(redisPub, redisSub));
    logger.info('Socket.IO Redis adapter enabled for horizontal scaling');
  }

  // Optional JWT handshake auth (guests can still watch live match read-only)
  io.use((socket, next) => {
    const token =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : undefined;
    if (token) {
      try {
        socket.data.user = verifyAccessToken(token);
      } catch {
        // Treat expired token as guest; client can refresh & reconnect
      }
    }
    socket.data.joinedMatches = new Set();
    next();
  });

  const emitPresence = async (matchId: string) => {
    const room = io.sockets.adapter.rooms.get(`match:${matchId}`);
    const count = room ? room.size : 0;
    if (isRedisAvailable()) {
      try {
        await redis.set(`presence:${matchId}`, String(count), 'EX', 60);
      } catch {
        // Non-fatal
      }
    }
    io.to(`match:${matchId}`).emit(SOCKET_EVENTS.PRESENCE_COUNT, {
      matchId,
      viewerCount: count,
    });
  };

  io.on('connection', (socket) => {
    const user = socket.data.user;
    if (user) {
      void socket.join(`user:${user.id}`);
      if (user.role === 'ADMIN') {
        void socket.join('admin:matches');
      }
    }

    socket.on(SOCKET_EVENTS.MATCH_JOIN, async (raw) => {
      const parsed = matchJoinSchema.safeParse(raw);
      if (!parsed.success) return;

      const { matchId, lastCycleNumber, lastSeq } = parsed.data;
      const room = `match:${matchId}`;
      await socket.join(room);
      socket.data.joinedMatches?.add(matchId);

      try {
        const snapshot = await buildMatchSnapshot(matchId);

        // Missed-ball replay if client reconnected within the same cycle with a bounded gap
        if (
          lastCycleNumber !== undefined &&
          lastSeq !== undefined &&
          lastCycleNumber === snapshot.match.cycleNumber &&
          lastSeq < snapshot.match.lastSeq &&
          snapshot.match.lastSeq - lastSeq <= 200
        ) {
          let cursor = lastSeq;
          let hasMore = true;
          while (hasMore) {
            const batch = await getReplayBalls({
              matchId,
              cycleNumber: snapshot.match.cycleNumber,
              fromSeq: cursor,
              limit: 50,
            });
            if (batch.balls.length > 0) {
              const payload: MatchReplayBatchEvent = {
                matchId,
                cycleNumber: snapshot.match.cycleNumber,
                balls: batch.balls,
                fromSeq: batch.balls[0].seq,
                toSeq: batch.balls[batch.balls.length - 1].seq,
                hasMore: batch.hasMore,
              };
              socket.emit(SOCKET_EVENTS.MATCH_REPLAY_BATCH, payload);
              cursor = payload.toSeq;
            }
            hasMore = batch.hasMore && batch.balls.length > 0;
          }
        }

        socket.emit(SOCKET_EVENTS.MATCH_SNAPSHOT, snapshot);
        await emitPresence(matchId);
      } catch (err) {
        logger.debug({ err, matchId }, 'Failed to handle match:join');
      }
    });

    socket.on(SOCKET_EVENTS.MATCH_LEAVE, async (raw: { matchId?: string }) => {
      if (!raw?.matchId) return;
      await socket.leave(`match:${raw.matchId}`);
      socket.data.joinedMatches?.delete(raw.matchId);
      await emitPresence(raw.matchId);
    });

    socket.on(SOCKET_EVENTS.MATCH_REPLAY, async (raw) => {
      const parsed = matchReplaySchema.safeParse(raw);
      if (!parsed.success) return;
      try {
        const batch = await getReplayBalls({
          matchId: parsed.data.matchId,
          cycleNumber: parsed.data.cycleNumber,
          fromSeq: parsed.data.fromSeq,
          limit: 100,
        });
        if (batch.balls.length > 0) {
          socket.emit(SOCKET_EVENTS.MATCH_REPLAY_BATCH, {
            matchId: parsed.data.matchId,
            cycleNumber: batch.cycleNumber,
            balls: batch.balls,
            fromSeq: batch.balls[0].seq,
            toSeq: batch.balls[batch.balls.length - 1].seq,
            hasMore: batch.hasMore,
          });
        }
      } catch (err) {
        logger.debug({ err }, 'Replay request failed');
      }
    });

    socket.on(SOCKET_EVENTS.CHAT_SEND, async (raw) => {
      const parsed = chatSendSocketSchema.safeParse(raw);
      if (!parsed.success) return;

      if (!socket.data.user) {
        socket.emit(SOCKET_EVENTS.CHAT_REJECTED, {
          clientMsgId: parsed.data.clientMsgId,
          reason: 'Please sign in to join the live fan chat.',
        });
        return;
      }

      try {
        const result = await processAndStoreChatMessage({
          matchId: parsed.data.matchId,
          userId: socket.data.user.id,
          body: parsed.data.body,
        });

        if (!result.accepted) {
          socket.emit(SOCKET_EVENTS.CHAT_REJECTED, {
            clientMsgId: parsed.data.clientMsgId,
            reason: result.reason || 'Message rejected by moderation.',
            mutedUntil: result.mutedUntil ?? null,
          });
          return;
        }

        io.to(`match:${parsed.data.matchId}`).emit(SOCKET_EVENTS.CHAT_MESSAGE, result.message);
        await publishRealtimeEvent({
          type: 'chat_message',
          matchId: parsed.data.matchId,
          message: result.message!,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        logger.error({ err }, 'Socket chat error');
        socket.emit(SOCKET_EVENTS.CHAT_REJECTED, {
          clientMsgId: parsed.data.clientMsgId,
          reason: 'Could not send message right now. Try again.',
        });
      }
    });

    socket.on('disconnect', async () => {
      const joined = socket.data.joinedMatches;
      if (!joined) return;
      for (const matchId of joined) {
        await emitPresence(matchId);
      }
    });
  });

  return io;
}

