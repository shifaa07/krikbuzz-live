import { Router } from 'express';
import {
  adminModerationSchema,
  adminSimulateSchema,
  SOCKET_EVENTS,
} from '@krikbuzz/shared';
import type { Server } from 'socket.io';
import { checkDatabaseHealth } from '../../config/db.js';
import { checkRedisHealth } from '../../config/redis.js';
import {
  ChatMessageModel,
  MatchModel,
  PredictionModel,
  SimulationAuditLogModel,
  UserModel,
} from '../../models/index.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { AppError } from '../../middleware/error-handler.js';
import { getAiTelemetry } from '../ai/gemini.service.js';
import { buildMatchSnapshot, invalidateMatchCache } from '../matches/matches.service.js';
import { simulator } from '../simulator/simulator.service.js';
import { publishRealtimeEvent } from '../../realtime/pubsub.js';

export function createAdminRouter(getIO: () => Server | null) {
  const router = Router();
  router.use(requireAuth, requireRole('ADMIN'));

  router.get('/overview', async (_req, res, next) => {
    try {
      const [dbHealthy, redisHealthy, demoMatch, usersCount, predictionsCount, flaggedCount, recentLogs] =
        await Promise.all([
          checkDatabaseHealth(),
          checkRedisHealth(),
          MatchModel.findById('demo').lean(),
          UserModel.countDocuments(),
          PredictionModel.countDocuments(),
          ChatMessageModel.countDocuments({ moderationStatus: { $in: ['FLAGGED', 'BLOCKED'] } }),
          SimulationAuditLogModel.find().sort({ createdAt: -1 }).limit(15).lean(),
        ]);

      const actorIds = Array.from(
        new Set(recentLogs.map((l) => l.actorUserId).filter((id): id is string => Boolean(id)))
      );
      const actors = actorIds.length
        ? await UserModel.find({ _id: { $in: actorIds } }).select('_id username').lean()
        : [];
      const actorMap = new Map(actors.map((a) => [a._id, a.username]));

      const io = getIO();
      const connectedSockets = io ? io.engine.clientsCount : 0;

      res.json({
        ok: true,
        data: {
          health: {
            database: dbHealthy,
            redis: redisHealthy,
            connectedSockets,
          },
          ai: getAiTelemetry(),
          demoMatch: demoMatch
            ? {
                id: demoMatch._id,
                status: demoMatch.status,
                cycleNumber: demoMatch.cycleNumber,
                lastSeq: demoMatch.lastSeq,
                currentInningsNumber: demoMatch.currentInningsNumber,
                simEnabled: demoMatch.simEnabled,
                simIntervalMs: demoMatch.simIntervalMs,
                resultText: demoMatch.resultText,
              }
            : null,
          counts: {
            users: usersCount,
            predictions: predictionsCount,
            flaggedMessages: flaggedCount,
          },
          recentLogs: recentLogs.map((l) => ({
            id: l._id,
            matchId: l.matchId,
            action: l.action,
            actor: l.actorUserId ? (actorMap.get(l.actorUserId) ?? 'system') : 'system',
            payload: l.payload,
            createdAt: new Date(l.createdAt).toISOString(),
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/matches/:matchId/simulate',
    validateBody(adminSimulateSchema),
    async (req, res, next) => {
      try {
        const matchId = String(req.params.matchId);
        const match = await MatchModel.findById(matchId).lean();
        if (!match) {
          throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found`);
        }

        const { action, count, intervalMs } = req.body;
        let detail: Record<string, unknown> = { action };

        if (action === 'STEP') {
          const ball = await simulator.commitNextBall(matchId);
          detail = { action, seq: ball?.seq ?? null };
        } else if (action === 'BURST') {
          const steps = Math.min(24, Math.max(1, count ?? 6));
          const emitted: number[] = [];
          for (let i = 0; i < steps; i++) {
            const b = await simulator.commitNextBall(matchId);
            if (!b) break;
            emitted.push(b.seq);
          }
          detail = { action, count: emitted.length, seqs: emitted };
        } else if (action === 'START') {
          await MatchModel.updateOne(
            { _id: matchId },
            { $set: { simEnabled: true, ...(match.status === 'PAUSED' ? { status: 'LIVE' } : {}) } }
          );
          await invalidateMatchCache(matchId);
          await simulator.broadcastSnapshotAndStatus(matchId);
        } else if (action === 'PAUSE') {
          await MatchModel.updateOne(
            { _id: matchId },
            { $set: { simEnabled: false, ...(match.status === 'LIVE' ? { status: 'PAUSED' } : {}) } }
          );
          await invalidateMatchCache(matchId);
          await simulator.broadcastSnapshotAndStatus(matchId);
        } else if (action === 'SET_INTERVAL') {
          const nextMs = Math.min(30000, Math.max(1000, intervalMs ?? 3000));
          await MatchModel.updateOne({ _id: matchId }, { $set: { simIntervalMs: nextMs } });
          detail = { action, intervalMs: nextMs };
          await invalidateMatchCache(matchId);
          await simulator.broadcastSnapshotAndStatus(matchId);
        } else if (action === 'RESET') {
          const newCycle = await simulator.resetMatchCycle(matchId, req.user!.id);
          const snapshot = await buildMatchSnapshot(matchId, { bypassCache: true });
          res.json({ ok: true, data: { action, newCycle, snapshot } });
          return;
        }

        await SimulationAuditLogModel.create({
          matchId,
          actorUserId: req.user!.id,
          action,
          payload: detail,
        });

        const snapshot = await buildMatchSnapshot(matchId, { bypassCache: true });
        res.json({ ok: true, data: { detail, snapshot } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/matches/:matchId/moderation', async (req, res, next) => {
    try {
      const matchId = String(req.params.matchId);
      const exists = await MatchModel.exists({ _id: matchId });
      if (!exists) {
        throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found`);
      }
      const messages = await ChatMessageModel.find({
        matchId,
        moderationStatus: { $in: ['FLAGGED', 'BLOCKED'] },
      })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();

      const userIds = Array.from(new Set(messages.map((m) => m.userId)));
      const users = userIds.length
        ? await UserModel.find({ _id: { $in: userIds } })
            .select('_id username role isMuted mutedUntil')
            .lean()
        : [];
      const userMap = new Map(users.map((u) => [u._id, u]));

      res.json({
        ok: true,
        data: messages.map((m) => {
          const u = userMap.get(m.userId);
          return {
            id: m._id,
            matchId: m.matchId,
            body: m.body,
            moderationStatus: m.moderationStatus,
            moderationReason: m.moderationReason,
            flaggedByAi: m.flaggedByAi,
            createdAt: new Date(m.createdAt).toISOString(),
            user: u
              ? { id: u._id, username: u.username, role: u.role, isMuted: u.isMuted, mutedUntil: u.mutedUntil }
              : { id: m.userId, username: 'fan', role: 'FAN', isMuted: false, mutedUntil: null },
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/chat/:messageId',
    validateBody(adminModerationSchema),
    async (req, res, next) => {
      try {
        const messageId = String(req.params.messageId);
        const existing = await ChatMessageModel.findById(messageId).lean();
        if (!existing) {
          throw new AppError(404, 'MESSAGE_NOT_FOUND', 'Chat message not found');
        }

        const user = await UserModel.findById(existing.userId).select('_id username role').lean();
        const { action, muteMinutes } = req.body;

        if (action === 'APPROVE') {
          const updated = await ChatMessageModel.findByIdAndUpdate(
            messageId,
            { $set: { moderationStatus: 'APPROVED', moderationReason: 'Approved by admin' } },
            { new: true }
          ).lean();
          const approvedPayload = {
            id: updated!._id,
            matchId: updated!.matchId,
            user: user ? { id: user._id, username: user.username, role: user.role } : { id: existing.userId, username: 'fan', role: 'FAN' as const },
            body: updated!.body,
            moderationStatus: updated!.moderationStatus,
            createdAt: new Date(updated!.createdAt).toISOString(),
          };
          getIO()?.to(`match:${existing.matchId}`).emit(SOCKET_EVENTS.CHAT_MESSAGE, approvedPayload);
          await publishRealtimeEvent({
            type: 'chat_message',
            matchId: existing.matchId,
            message: approvedPayload,
            timestamp: new Date().toISOString(),
          });
        } else if (action === 'DELETE') {
          await ChatMessageModel.updateOne(
            { _id: messageId },
            { $set: { moderationStatus: 'BLOCKED', moderationReason: 'Deleted by admin' } }
          );
          getIO()?.to(`match:${existing.matchId}`).emit(SOCKET_EVENTS.CHAT_DELETED, {
            messageId: existing._id,
          });
          await publishRealtimeEvent({
            type: 'chat_deleted',
            matchId: existing.matchId,
            messageId: existing._id,
            timestamp: new Date().toISOString(),
          });
        } else if (action === 'MUTE_USER') {
          const mins = Math.min(1440, Math.max(1, muteMinutes ?? 15));
          await UserModel.updateOne(
            { _id: existing.userId },
            { $set: { isMuted: true, mutedUntil: new Date(Date.now() + mins * 60 * 1000) } }
          );
          await ChatMessageModel.updateOne(
            { _id: messageId },
            { $set: { moderationStatus: 'BLOCKED', moderationReason: `User muted for ${mins}m` } }
          );
          getIO()?.to(`match:${existing.matchId}`).emit(SOCKET_EVENTS.CHAT_DELETED, {
            messageId: existing._id,
          });
          await publishRealtimeEvent({
            type: 'chat_deleted',
            matchId: existing.matchId,
            messageId: existing._id,
            timestamp: new Date().toISOString(),
          });
        }

        await SimulationAuditLogModel.create({
          matchId: existing.matchId,
          actorUserId: req.user!.id,
          action: 'MODERATION',
          payload: { messageId, moderationAction: action, muteMinutes: muteMinutes ?? null },
        });

        res.json({ ok: true, data: { messageId, action } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/audit-logs', async (_req, res, next) => {
    try {
      const logs = await SimulationAuditLogModel.find().sort({ createdAt: -1 }).limit(50).lean();
      const actorIds = Array.from(
        new Set(logs.map((l) => l.actorUserId).filter((id): id is string => Boolean(id)))
      );
      const actors = actorIds.length
        ? await UserModel.find({ _id: { $in: actorIds } }).select('_id username').lean()
        : [];
      const actorMap = new Map(actors.map((a) => [a._id, a.username]));

      res.json({
        ok: true,
        data: logs.map((l) => ({
          id: l._id,
          matchId: l.matchId,
          action: l.action,
          actor: l.actorUserId ? (actorMap.get(l.actorUserId) ?? 'system') : 'system',
          payload: l.payload,
          createdAt: new Date(l.createdAt).toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
