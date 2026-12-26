import { Router } from 'express';
import { z } from 'zod';
import {
  askMatchSchema,
  chatMessageSchema,
  createPredictionSchema,
  SOCKET_EVENTS,
} from '@krikbuzz/shared';
import type { Server } from 'socket.io';
import { AskAiLogModel, MatchModel } from '../../models/index.js';
import { optionalAuth, requireAuth } from '../../middleware/auth.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { createRateLimiter } from '../../middleware/rate-limit.js';
import { AppError } from '../../middleware/error-handler.js';
import {
  buildFullScorecard,
  buildGroundedFactSheet,
  buildMatchSnapshot,
  getCommentaryFeed,
  getReplayBalls,
  listMatches,
} from './matches.service.js';
import {
  getLeaderboard,
  getUserPredictions,
  submitPrediction,
} from '../predictions/predictions.service.js';
import {
  getApprovedChatMessages,
  processAndStoreChatMessage,
} from '../chat/chat.service.js';
import { askGroundedMatchAssistant } from '../ai/gemini.service.js';
import { publishRealtimeEvent } from '../../realtime/pubsub.js';

const ballsQuerySchema = z.object({
  fromSeq: z.coerce.number().int().min(0).optional(),
  since: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cycle: z.coerce.number().int().min(1).optional(),
});

const commentaryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(80).default(30),
  beforeSeq: z.coerce.number().int().min(1).optional(),
});

const leaderboardQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const chatQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().datetime().optional(),
});

async function assertMatchExists(matchId: string): Promise<void> {
  const exists = await MatchModel.exists({ _id: matchId });
  if (!exists) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found`);
  }
}

export function createMatchesRouter(getIO: () => Server | null) {
  const router = Router();

  const predictionLimiter = createRateLimiter({ name: 'predict', limit: 12, windowSec: 60 });
  const askLimiter = createRateLimiter({ name: 'ask_ai', limit: 5, windowSec: 60 });

  router.get('/', async (_req, res, next) => {
    try {
      const matches = await listMatches();
      res.json({ ok: true, data: matches });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:matchId', async (req, res, next) => {
    try {
      const snapshot = await buildMatchSnapshot(String(req.params.matchId));
      res.json({ ok: true, data: snapshot });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:matchId/scorecard', async (req, res, next) => {
    try {
      const scorecard = await buildFullScorecard(String(req.params.matchId));
      res.json({ ok: true, data: scorecard });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:matchId/balls', validateQuery(ballsQuerySchema), async (req, res, next) => {
    try {
      const { fromSeq, since, limit, cycle } = req.query as unknown as z.infer<typeof ballsQuerySchema>;
      const result = await getReplayBalls({
        matchId: String(req.params.matchId),
        cycleNumber: cycle,
        fromSeq: since ?? fromSeq ?? 0,
        limit,
      });
      res.json({ ok: true, data: result });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:matchId/commentary', validateQuery(commentaryQuerySchema), async (req, res, next) => {
    try {
      const { limit, beforeSeq } = req.query as unknown as z.infer<typeof commentaryQuerySchema>;
      const items = await getCommentaryFeed({
        matchId: String(req.params.matchId),
        limit,
        beforeSeq,
      });
      res.json({ ok: true, data: items });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:matchId/predictions/active', optionalAuth, async (req, res, next) => {
    try {
      const matchId = String(req.params.matchId);
      const snapshot = await buildMatchSnapshot(matchId);
      const myPredictions = req.user ? await getUserPredictions(req.user.id, matchId) : [];
      res.json({
        ok: true,
        data: {
          window: snapshot.openPredictionWindow,
          myPredictions,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:matchId/predictions',
    requireAuth,
    predictionLimiter,
    validateBody(createPredictionSchema),
    async (req, res, next) => {
      try {
        const record = await submitPrediction({
          userId: req.user!.id,
          matchId: String(req.params.matchId),
          inningsNumber: req.body.inningsNumber,
          targetOverNumber: req.body.targetOverNumber,
          kind: req.body.kind,
          choice: req.body.choice,
        });
        res.status(201).json({ ok: true, data: record });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/:matchId/predictions/me', requireAuth, async (req, res, next) => {
    try {
      const items = await getUserPredictions(req.user!.id, String(req.params.matchId));
      res.json({ ok: true, data: items });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:matchId/leaderboard', validateQuery(leaderboardQuerySchema), async (req, res, next) => {
    try {
      const matchId = String(req.params.matchId);
      await assertMatchExists(matchId);
      const { limit } = req.query as unknown as z.infer<typeof leaderboardQuerySchema>;
      const entries = await getLeaderboard(matchId, limit);
      res.json({ ok: true, data: entries });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:matchId/chat', validateQuery(chatQuerySchema), async (req, res, next) => {
    try {
      const matchId = String(req.params.matchId);
      await assertMatchExists(matchId);
      const { limit, before } = req.query as unknown as z.infer<typeof chatQuerySchema>;
      const messages = await getApprovedChatMessages(matchId, limit, before);
      res.json({ ok: true, data: messages });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:matchId/chat',
    requireAuth,
    validateBody(chatMessageSchema),
    async (req, res, next) => {
      try {
        const matchId = String(req.params.matchId);
        await assertMatchExists(matchId);
        const result = await processAndStoreChatMessage({
          matchId,
          userId: req.user!.id,
          body: req.body.body,
        });
        if (!result.accepted) {
          if (result.retryAfterSec) {
            res.setHeader('Retry-After', String(result.retryAfterSec));
          }
          res.status(result.httpStatus).json({
            ok: false,
            error: {
              code: result.errorCode ?? 'CHAT_MODERATION_BLOCKED',
              message: result.reason || 'Message rejected by moderation',
              details: {
                mutedUntil: result.mutedUntil ?? null,
                ...(result.retryAfterSec ? { retryAfterSec: result.retryAfterSec } : {}),
              },
            },
          });
          return;
        }
        getIO()?.to(`match:${matchId}`).emit(SOCKET_EVENTS.CHAT_MESSAGE, result.message);
        await publishRealtimeEvent({
          type: 'chat_message',
          matchId,
          message: result.message!,
          timestamp: new Date().toISOString(),
        });
        res.status(201).json({ ok: true, data: result.message });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:matchId/ask',
    requireAuth,
    askLimiter,
    validateBody(askMatchSchema),
    async (req, res, next) => {
      try {
        const matchId = String(req.params.matchId);
        const { groundedBallSeq, factSheetJson, fallbackFacts } =
          await buildGroundedFactSheet(matchId);

        const aiResult = await askGroundedMatchAssistant({
          question: req.body.question,
          factSheetJson,
          fallbackFacts,
        });

        const log = await AskAiLogModel.create({
          matchId,
          userId: req.user!.id,
          question: req.body.question,
          answer: aiResult.answer,
          category: aiResult.category,
          groundedBallSeq,
          citedFacts: aiResult.citations,
          source: aiResult.source,
          latencyMs: aiResult.latencyMs,
        });

        res.status(201).json({
          ok: true,
          data: {
            id: log._id,
            question: log.question,
            answer: log.answer,
            category: log.category,
            groundedBallSeq: log.groundedBallSeq,
            citations: aiResult.citations,
            source: log.source,
            latencyMs: log.latencyMs,
            createdAt: new Date(log.createdAt).toISOString(),
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/:matchId/ask/history', requireAuth, async (req, res, next) => {
    try {
      const matchId = String(req.params.matchId);
      await assertMatchExists(matchId);
      const rows = await AskAiLogModel.find({ matchId, userId: req.user!.id })
        .sort({ createdAt: -1 })
        .limit(15)
        .lean();
      res.json({
        ok: true,
        data: rows.map((r) => ({
          id: r._id,
          question: r.question,
          answer: r.answer,
          category: r.category ?? null,
          groundedBallSeq: r.groundedBallSeq,
          citations: Array.isArray(r.citedFacts) ? r.citedFacts : [],
          source: r.source,
          latencyMs: r.latencyMs,
          createdAt: new Date(r.createdAt).toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
