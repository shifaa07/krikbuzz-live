import mongoose from 'mongoose';
import type { Server } from 'socket.io';
import {
  calcRunRate,
  formatOvers,
  SOCKET_EVENTS,
  type BallCommentaryEvent,
  type BallNewEvent,
  type LeaderboardUpdateEvent,
  type MatchStatus,
  type MatchStatusEvent,
  type PredictionLockedEvent,
  type PredictionPersonalEvent,
  type PredictionSettledEvent,
} from '@krikbuzz/shared';
import {
  BallModel,
  CommentaryModel,
  FallOfWicketModel,
  InningsModel,
  MatchModel,
  PredictionModel,
  SimulationAuditLogModel,
  SimulatorLockModel,
} from '../../models/index.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { redis, isRedisAvailable } from '../../config/redis.js';
import { publishBallEvent, publishRealtimeEvent } from '../../realtime/pubsub.js';
import {
  applyDelivery,
  buildBallBadge,
  computeRequiredRunRate,
  pickNextBowler,
  reduceInningsStats,
  type EnginePlayer,
  type PersistedBallLike,
} from '../cricket/engine.js';
import { generateSimulatedDelivery } from '../cricket/ball-generator.js';
import { buildFallbackCommentary, generateBallCommentary } from '../ai/gemini.service.js';
import {
  buildMatchSnapshot,
  invalidateMatchCache,
  loadHydratedMatch,
} from '../matches/matches.service.js';
import {
  lockPredictionsForOver,
  settlePredictionsForOver,
  syncLeaderboardRedis,
  voidRemainingInningsPredictions,
} from '../predictions/predictions.service.js';

const INSTANCE_ID = `api-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Atomically reserves the next monotonically increasing ball sequence number
 * for a live match using MongoDB's single-document atomic $inc operator.
 */
export async function reserveNextBallSeq(
  matchId: string
): Promise<{ cycleNumber: number; seq: number; currentInningsNumber: number } | null> {
  const updated = await MatchModel.findOneAndUpdate(
    { _id: matchId, status: { $in: ['LIVE', 'UPCOMING'] } },
    { $inc: { lastSeq: 1 } },
    { new: true, projection: { cycleNumber: 1, lastSeq: 1, currentInningsNumber: 1 } }
  ).lean();

  if (!updated) return null;
  return {
    cycleNumber: updated.cycleNumber,
    seq: updated.lastSeq,
    currentInningsNumber: updated.currentInningsNumber,
  };
}

class MatchSimulatorManager {
  private io: Server | null = null;
  private timer: NodeJS.Timeout | null = null;
  private isTicking = false;
  private nextPhaseAt: number | null = null;
  private pendingPhase: 'START_INNINGS_2' | 'RESET_CYCLE' | null = null;
  private commentaryInFlight = new Set<string>();

  attachIO(io: Server) {
    this.io = io;
  }

  private lockKey(matchId: string) {
    return `lock:sim:${matchId}`;
  }

  private async acquireLeaderLock(matchId: string, ttlMs = 9000): Promise<boolean> {
    const key = this.lockKey(matchId);
    if (isRedisAvailable()) {
      try {
        const res = await redis.set(key, INSTANCE_ID, 'PX', ttlMs, 'NX');
        if (res === 'OK') return true;
        const currentOwner = await redis.get(key);
        if (currentOwner === INSTANCE_ID) {
          await redis.pexpire(key, ttlMs);
          return true;
        }
        return false;
      } catch {
        // Fall through to MongoDB atomic lease lock
      }
    }

    // MongoDB atomic lease lock prevents multiple instances from simulating
    // the same match even when Redis is not configured.
    try {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + ttlMs);
      const lock = await SimulatorLockModel.findOneAndUpdate(
        {
          _id: key,
          $or: [{ ownerId: INSTANCE_ID }, { expiresAt: { $lte: now } }],
        },
        { $set: { ownerId: INSTANCE_ID, expiresAt } },
        { upsert: true, new: true }
      ).lean();
      return lock?.ownerId === INSTANCE_ID;
    } catch (err) {
      // Duplicate key (11000) means another instance holds a live lease
      if (err && typeof err === 'object' && 'code' in err && (err as { code?: number }).code === 11000) {
        return false;
      }
      logger.warn({ err }, 'Simulator lock check failed — skipping tick');
      return false;
    }
  }

  async releaseLeaderLock(matchId: string): Promise<void> {
    const key = this.lockKey(matchId);
    if (isRedisAvailable()) {
      try {
        const currentOwner = await redis.get(key);
        if (currentOwner === INSTANCE_ID) {
          await redis.del(key);
        }
      } catch {
        // Non-fatal
      }
    }
    if (mongoose.connection.readyState === 1) {
      try {
        await SimulatorLockModel.deleteOne({ _id: key, ownerId: INSTANCE_ID });
      } catch {
        // Non-fatal
      }
    }
  }

  /**
   * Ensures `Match.lastSeq` is never behind the highest persisted Ball.seq
   * after a process restart or crash.
   */
  async reconcileLastSeq(matchId: string): Promise<void> {
    if (mongoose.connection.readyState !== 1) return;
    try {
      const match = await MatchModel.findById(matchId).select('cycleNumber lastSeq').lean();
      if (!match) return;
      const latestBall = await BallModel.findOne({
        matchId,
        cycleNumber: match.cycleNumber,
      })
        .sort({ seq: -1 })
        .select('seq')
        .lean();

      if (latestBall && latestBall.seq > match.lastSeq) {
        await MatchModel.updateOne(
          { _id: matchId, lastSeq: { $lt: latestBall.seq } },
          { $set: { lastSeq: latestBall.seq } }
        );
        logger.info({ matchId, recoveredSeq: latestBall.seq }, 'Reconciled match lastSeq from persisted balls');
      }
    } catch (err) {
      logger.warn({ err, matchId }, 'Failed to reconcile lastSeq on startup');
    }
  }

  async start(): Promise<void> {
    if (this.timer) return;
    if (!env.SIM_AUTO_START) {
      logger.info('Ball simulator auto-start disabled via SIM_AUTO_START=false');
      return;
    }
    await this.reconcileLastSeq(env.DEMO_MATCH_ID);
    logger.info(
      { matchId: env.DEMO_MATCH_ID, intervalMs: env.SIM_INTERVAL_MS },
      'Starting always-live ball simulator'
    );
    this.scheduleLoop();
  }

  stop(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    void this.releaseLeaderLock(env.DEMO_MATCH_ID);
  }

  private scheduleLoop(delayMs?: number): void {
    if (this.timer) clearTimeout(this.timer);
    const ms = Math.max(1000, delayMs ?? env.SIM_INTERVAL_MS);
    this.timer = setTimeout(async () => {
      try {
        await this.tick(env.DEMO_MATCH_ID);
      } catch (err) {
        logger.error({ err }, 'Simulator tick error');
      } finally {
        const nextDelay = await this.getConfiguredInterval(env.DEMO_MATCH_ID);
        if (this.timer !== null) {
          this.scheduleLoop(nextDelay);
        }
      }
    }, ms);
  }

  private async getConfiguredInterval(matchId: string): Promise<number> {
    try {
      const match = await MatchModel.findById(matchId).select('simIntervalMs').lean();
      return Math.max(1000, match?.simIntervalMs ?? env.SIM_INTERVAL_MS);
    } catch {
      return env.SIM_INTERVAL_MS;
    }
  }

  async tick(matchId: string): Promise<void> {
    if (this.isTicking) return;
    if (mongoose.connection.readyState !== 1) {
      logger.debug({ matchId }, 'MongoDB not connected — skipping simulator tick gracefully');
      return;
    }
    this.isTicking = true;
    try {
      const isLeader = await this.acquireLeaderLock(matchId);
      if (!isLeader) return;

      const match = await MatchModel.findById(matchId).lean();
      if (!match || !match.simEnabled || match.status === 'PAUSED') return;

      if (match.status === 'INNINGS_BREAK') {
        if (!this.nextPhaseAt || this.pendingPhase !== 'START_INNINGS_2') {
          this.pendingPhase = 'START_INNINGS_2';
          this.nextPhaseAt = Date.now() + env.SIM_INNINGS_BREAK_MS;
          return;
        }
        if (Date.now() >= this.nextPhaseAt) {
          this.pendingPhase = null;
          this.nextPhaseAt = null;
          await this.startSecondInnings(matchId);
        }
        return;
      }

      if (match.status === 'COMPLETED') {
        if (!this.nextPhaseAt || this.pendingPhase !== 'RESET_CYCLE') {
          this.pendingPhase = 'RESET_CYCLE';
          this.nextPhaseAt = Date.now() + env.SIM_INTERMISSION_MS;
          return;
        }
        if (Date.now() >= this.nextPhaseAt) {
          this.pendingPhase = null;
          this.nextPhaseAt = null;
          await this.resetMatchCycle(matchId);
        }
        return;
      }

      if (match.status === 'LIVE' || match.status === 'UPCOMING') {
        await this.commitNextBall(matchId);
      }
    } finally {
      this.isTicking = false;
    }
  }

  async startSecondInnings(matchId: string): Promise<void> {
    const h = await loadHydratedMatch(matchId);
    const inn1 = await InningsModel.findOne({
      matchId: h.match._id,
      cycleNumber: h.match.cycleNumber,
      inningsNumber: 1,
    }).lean();
    if (!inn1) return;

    const existingInn2 = await InningsModel.exists({
      matchId: h.match._id,
      cycleNumber: h.match.cycleNumber,
      inningsNumber: 2,
    });
    if (existingInn2) return;

    const battingIsA = inn1.bowlingTeamId === h.teamA._id;
    const battingPlayers = battingIsA ? h.teamAPlayers : h.teamBPlayers;
    const bowlingPlayers = battingIsA ? h.teamBPlayers : h.teamAPlayers;
    const openingBowler = pickNextBowler(
      bowlingPlayers.map((p) => ({
        id: p._id,
        fullName: p.fullName,
        shortName: p.shortName,
        role: p.role,
        battingOrder: p.battingOrder,
      })),
      null,
      new Map(),
      h.match.oversLimit
    );

    await InningsModel.create({
      matchId: h.match._id,
      cycleNumber: h.match.cycleNumber,
      inningsNumber: 2,
      battingTeamId: battingIsA ? h.teamA._id : h.teamB._id,
      bowlingTeamId: battingIsA ? h.teamB._id : h.teamA._id,
      target: inn1.runs + 1,
      strikerId: battingPlayers[0]._id,
      nonStrikerId: battingPlayers[1]._id,
      currentBowlerId: openingBowler,
    });

    await MatchModel.updateOne(
      { _id: h.match._id },
      { $set: { status: 'LIVE', currentInningsNumber: 2, resultText: null } }
    );

    await invalidateMatchCache(matchId);
    await this.broadcastSnapshotAndStatus(matchId);
  }

  async resetMatchCycle(matchId: string, actorUserId?: string): Promise<number> {
    this.pendingPhase = null;
    this.nextPhaseAt = null;

    const h = await loadHydratedMatch(matchId);

    // Void any unsettled predictions from the previous cycle
    await PredictionModel.updateMany(
      { matchId, cycleNumber: h.match.cycleNumber, status: { $in: ['PENDING', 'LOCKED'] } },
      { $set: { status: 'VOID', settledAt: new Date() } }
    );

    // Atomic cycle increment + sequence reset
    const updated = await MatchModel.findOneAndUpdate(
      { _id: matchId },
      {
        $inc: { cycleNumber: 1 },
        $set: {
          status: 'LIVE',
          currentInningsNumber: 1,
          lastSeq: 0,
          resultText: null,
          simEnabled: true,
        },
      },
      { new: true }
    ).lean();

    const nextCycle = updated?.cycleNumber ?? h.match.cycleNumber + 1;
    const battingIsA = nextCycle % 2 === 1;
    const tossWinnerId = battingIsA ? h.teamA._id : h.teamB._id;
    const battingPlayers = battingIsA ? h.teamAPlayers : h.teamBPlayers;
    const bowlingPlayers = battingIsA ? h.teamBPlayers : h.teamAPlayers;
    const openingBowler = pickNextBowler(
      bowlingPlayers.map((p) => ({
        id: p._id,
        fullName: p.fullName,
        shortName: p.shortName,
        role: p.role,
        battingOrder: p.battingOrder,
      })),
      null,
      new Map(),
      h.match.oversLimit
    );

    await MatchModel.updateOne(
      { _id: matchId },
      { $set: { tossWinnerTeamId: tossWinnerId, tossDecision: 'BAT' } }
    );

    await InningsModel.create({
      matchId,
      cycleNumber: nextCycle,
      inningsNumber: 1,
      battingTeamId: tossWinnerId,
      bowlingTeamId: battingIsA ? h.teamB._id : h.teamA._id,
      strikerId: battingPlayers[0]._id,
      nonStrikerId: battingPlayers[1]._id,
      currentBowlerId: openingBowler,
    });

    if (actorUserId) {
      await SimulationAuditLogModel.create({
        matchId,
        actorUserId,
        action: 'RESET',
        payload: { nextCycle },
      });
    }

    await invalidateMatchCache(matchId);
    await this.broadcastSnapshotAndStatus(matchId);
    logger.info({ matchId, newCycle: nextCycle }, 'Match cycle rolled over cleanly');
    return nextCycle;
  }

  /**
   * Commits one delivery using MongoDB atomic sequence reservation ($inc on Match.lastSeq)
   * plus the unique compound index (matchId, cycleNumber, seq) on BallModel.
   */
  async commitNextBall(matchId: string) {
    const reservation = await reserveNextBallSeq(matchId);
    if (!reservation) return null;

    const { cycleNumber, seq: nextSeq, currentInningsNumber } = reservation;
    const h = await loadHydratedMatch(matchId);

    const inn = await InningsModel.findOne({
      matchId: h.match._id,
      cycleNumber,
      inningsNumber: currentInningsNumber,
    }).lean();

    if (!inn || inn.completed) {
      // Roll back the reserved sequence safely if innings was already closed
      await MatchModel.updateOne(
        { _id: matchId, cycleNumber, lastSeq: nextSeq },
        { $inc: { lastSeq: -1 } }
      );
      return null;
    }

    const battingIsA = inn.battingTeamId === h.teamA._id;
    const battingTeam = battingIsA ? h.teamA : h.teamB;
    const bowlingTeam = battingIsA ? h.teamB : h.teamA;
    const battingRoster: EnginePlayer[] = (battingIsA ? h.teamAPlayers : h.teamBPlayers).map((p) => ({
      id: p._id,
      fullName: p.fullName,
      shortName: p.shortName,
      role: p.role,
      battingOrder: p.battingOrder,
    }));
    const bowlingRoster: EnginePlayer[] = (battingIsA ? h.teamBPlayers : h.teamAPlayers).map((p) => ({
      id: p._id,
      fullName: p.fullName,
      shortName: p.shortName,
      role: p.role,
      battingOrder: p.battingOrder,
    }));

    const innBalls = (await BallModel.find({ inningsId: inn._id })
      .sort({ seq: 1 })
      .lean()) as PersistedBallLike[];

    const stats = reduceInningsStats({
      balls: innBalls,
      battingRoster,
      bowlingRoster,
      strikerId: inn.strikerId,
      nonStrikerId: inn.nonStrikerId,
      currentBowlerId: inn.currentBowlerId,
    });

    const currentOver = Math.floor(inn.legalBalls / 6);
    const deliveriesInCurrentOver = innBalls.filter((b) => b.overNumber === currentOver).length;
    const rrr = computeRequiredRunRate(inn.target, inn.runs, inn.legalBalls, h.match.oversLimit);

    const input = generateSimulatedDelivery({
      overNumber: currentOver,
      oversLimit: h.match.oversLimit,
      wickets: inn.wickets,
      freeHit: inn.freeHit,
      requiredRunRate: rrr.requiredRunRate,
    });

    const strikerId = inn.strikerId ?? battingRoster[0].id;
    const nonStrikerId = inn.nonStrikerId ?? battingRoster[1].id;
    const currentBowlerId = inn.currentBowlerId ?? bowlingRoster[Math.min(8, bowlingRoster.length - 1)].id;

    const transition = applyDelivery({
      currentInnings: {
        runs: inn.runs,
        wickets: inn.wickets,
        legalBalls: inn.legalBalls,
        extrasTotal: inn.extrasTotal,
        wides: inn.wides,
        noBalls: inn.noBalls,
        byes: inn.byes,
        legByes: inn.legByes,
        target: inn.target,
        strikerId,
        nonStrikerId,
        currentBowlerId,
        freeHit: inn.freeHit,
        partnershipRuns: inn.partnershipRuns,
        partnershipBalls: inn.partnershipBalls,
      },
      battingRoster,
      bowlingRoster,
      dismissedIds: stats.dismissedIds,
      bowlerLegalBalls: stats.bowlerLegalBalls,
      deliveriesInCurrentOver,
      oversLimit: h.match.oversLimit,
      input,
    });

    const d = transition.nextDelivery;

    let lockedOverNumber: number | null = null;
    let lockedCount = 0;
    if (deliveriesInCurrentOver === 0) {
      lockedCount = await lockPredictionsForOver({
        matchId: h.match._id,
        cycleNumber,
        inningsNumber: inn.inningsNumber,
        overNumber: d.overNumber,
      });
      lockedOverNumber = d.overNumber;
    }

    const createdBall = await BallModel.create({
      matchId: h.match._id,
      cycleNumber,
      inningsId: inn._id,
      seq: nextSeq,
      overNumber: d.overNumber,
      ballInOver: d.ballInOver,
      deliveryIndex: d.deliveryIndex,
      isLegal: d.isLegal,
      batterId: strikerId,
      nonStrikerId,
      bowlerId: currentBowlerId,
      runsOffBat: d.runsOffBat,
      extraType: d.extraType,
      extraRuns: d.extraRuns,
      totalRuns: d.totalRuns,
      isFour: d.isFour,
      isSix: d.isSix,
      isWicket: d.isWicket,
      wicketType: d.wicketType,
      dismissedPlayerId: d.dismissedPlayerId,
      scoreAfter: d.scoreAfter,
      wicketsAfter: d.wicketsAfter,
    });

    if (d.isWicket && d.dismissedPlayerId) {
      await FallOfWicketModel.create({
        inningsId: inn._id,
        wicketNumber: d.wicketsAfter,
        scoreAtFall: d.scoreAfter,
        oversAtFall: `${d.overNumber}.${d.ballInOver}`,
        dismissedPlayerId: d.dismissedPlayerId,
        ballId: createdBall._id,
      });
    }

    await InningsModel.updateOne(
      { _id: inn._id },
      {
        $set: {
          runs: transition.runs,
          wickets: transition.wickets,
          legalBalls: transition.legalBalls,
          extrasTotal: transition.extrasTotal,
          wides: transition.wides,
          noBalls: transition.noBalls,
          byes: transition.byes,
          legByes: transition.legByes,
          strikerId: transition.strikerId,
          nonStrikerId: transition.nonStrikerId,
          currentBowlerId: transition.currentBowlerId,
          freeHit: transition.freeHit,
          partnershipRuns: transition.partnershipRuns,
          partnershipBalls: transition.partnershipBalls,
          completed: transition.completed,
        },
      }
    );

    let settled: Awaited<ReturnType<typeof settlePredictionsForOver>> | null = null;
    if (transition.overCompleted && transition.completedOverNumber !== null) {
      settled = await settlePredictionsForOver({
        matchId: h.match._id,
        cycleNumber,
        inningsId: inn._id,
        inningsNumber: inn.inningsNumber,
        overNumber: transition.completedOverNumber,
      });
    }

    let nextStatus: MatchStatus = h.match.status === 'UPCOMING' ? 'LIVE' : h.match.status;
    let resultText: string | null = h.match.resultText;

    if (transition.completed) {
      await voidRemainingInningsPredictions({
        matchId: h.match._id,
        cycleNumber,
        inningsNumber: inn.inningsNumber,
      });

      if (inn.inningsNumber === 1) {
        nextStatus = 'INNINGS_BREAK';
        this.pendingPhase = 'START_INNINGS_2';
        this.nextPhaseAt = Date.now() + env.SIM_INNINGS_BREAK_MS;
      } else {
        nextStatus = 'COMPLETED';
        this.pendingPhase = 'RESET_CYCLE';
        this.nextPhaseAt = Date.now() + env.SIM_INTERMISSION_MS;

        const target = inn.target ?? 1;
        if (transition.runs >= target) {
          const wktsLeft = Math.max(0, 10 - transition.wickets);
          resultText = `${battingTeam.name} WON BY ${wktsLeft} ${wktsLeft === 1 ? 'WICKET' : 'WICKETS'}`;
        } else if (transition.runs === target - 1) {
          resultText = 'MATCH TIED';
        } else {
          const margin = target - 1 - transition.runs;
          resultText = `${bowlingTeam.name} WON BY ${margin} ${margin === 1 ? 'RUN' : 'RUNS'}`;
        }
      }

      await MatchModel.updateOne(
        { _id: h.match._id },
        { $set: { status: nextStatus, resultText } }
      );
    }

    const playerById = new Map<string, EnginePlayer>(
      [...battingRoster, ...bowlingRoster].map((p) => [p.id, p])
    );
    const badge = buildBallBadge(createdBall);
    const ballDTO = {
      id: createdBall._id,
      matchId: h.match._id,
      cycleNumber,
      inningsId: inn._id,
      inningsNumber: inn.inningsNumber,
      seq: createdBall.seq,
      overNumber: createdBall.overNumber,
      ballInOver: createdBall.ballInOver,
      overLabel: `${createdBall.overNumber}.${createdBall.ballInOver}`,
      isLegal: createdBall.isLegal,
      batterId: createdBall.batterId,
      batterName: playerById.get(createdBall.batterId)?.fullName ?? 'Batter',
      nonStrikerId: createdBall.nonStrikerId,
      bowlerId: createdBall.bowlerId,
      bowlerName: playerById.get(createdBall.bowlerId)?.fullName ?? 'Bowler',
      runsOffBat: createdBall.runsOffBat,
      extraType: createdBall.extraType,
      extraRuns: createdBall.extraRuns,
      totalRuns: createdBall.totalRuns,
      isFour: createdBall.isFour,
      isSix: createdBall.isSix,
      isWicket: createdBall.isWicket,
      wicketType: createdBall.wicketType,
      dismissedPlayerId: createdBall.dismissedPlayerId,
      dismissedPlayerName: createdBall.dismissedPlayerId
        ? (playerById.get(createdBall.dismissedPlayerId)?.fullName ?? 'Batter')
        : null,
      scoreAfter: createdBall.scoreAfter,
      wicketsAfter: createdBall.wicketsAfter,
      badgeLabel: badge.badgeLabel,
      badgeKind: badge.badgeKind,
      commentary: null,
      createdAt: new Date(createdBall.createdAt).toISOString(),
    };

    await invalidateMatchCache(matchId);

    // Broadcast immediately via Pub/Sub -> all raw /ws clients (within <1s)
    // and across backend instances when Redis is active.
    await publishBallEvent({
      type: 'ball',
      matchId,
      cycleNumber,
      seq: nextSeq,
      replayed: false,
      ball: ballDTO,
      score: {
        runs: transition.runs,
        wickets: transition.wickets,
        overs: formatOvers(transition.legalBalls),
        runRate: calcRunRate(transition.runs, transition.legalBalls),
        inningsNumber: inn.inningsNumber,
        target: inn.target,
      },
      timestamp: new Date().toISOString(),
    });

    const snapshot = await buildMatchSnapshot(matchId, { bypassCache: true });

    const nowIso = new Date().toISOString();
    if (lockedOverNumber !== null) {
      await publishRealtimeEvent({
        type: 'prediction_locked',
        matchId,
        cycleNumber,
        inningsNumber: inn.inningsNumber,
        overNumber: lockedOverNumber,
        lockedCount,
        timestamp: nowIso,
      });
    }

    if (settled && transition.completedOverNumber !== null) {
      const top = await syncLeaderboardRedis(matchId);
      await publishRealtimeEvent({
        type: 'prediction_settled',
        matchId,
        cycleNumber,
        inningsNumber: inn.inningsNumber,
        overNumber: transition.completedOverNumber,
        runsInOver: settled.outcome.runsInOver,
        actualBucket: settled.actualBucket,
        settledCount: settled.notifications.length,
        timestamp: nowIso,
      });
      if (settled.notifications.length > 0) {
        await publishRealtimeEvent({
          type: 'points_awarded',
          matchId,
          cycleNumber,
          inningsNumber: inn.inningsNumber,
          overNumber: transition.completedOverNumber,
          awards: settled.notifications.map((n) => ({
            userId: n.userId,
            predictionId: n.prediction.id,
            choice: n.prediction.choice,
            actualBucket: settled.actualBucket,
            outcome: n.prediction.outcome ?? null,
            pointsAwarded: n.prediction.pointsAwarded,
            newTotalPoints: n.newTotalPoints,
          })),
          timestamp: nowIso,
        });
      }
      await publishRealtimeEvent({
        type: 'leaderboard_update',
        matchId,
        top: top.slice(0, 25),
        timestamp: nowIso,
      });
    }

    if (this.io) {
      const room = `match:${matchId}`;
      const payload: BallNewEvent = {
        matchId,
        cycleNumber,
        seq: nextSeq,
        ball: ballDTO,
        snapshot,
        partnership: snapshot.partnership,
        openPredictionWindow: snapshot.openPredictionWindow,
      };
      this.io.to(room).emit(SOCKET_EVENTS.BALL_NEW, payload);

      if (lockedOverNumber !== null) {
        const lockEvt: PredictionLockedEvent = {
          matchId,
          cycleNumber,
          inningsNumber: inn.inningsNumber,
          overNumber: lockedOverNumber,
        };
        this.io.to(room).emit(SOCKET_EVENTS.PREDICTION_LOCKED, lockEvt);
      }

      if (settled && transition.completedOverNumber !== null) {
        const settledEvt: PredictionSettledEvent = {
          matchId,
          cycleNumber,
          inningsNumber: inn.inningsNumber,
          overNumber: transition.completedOverNumber,
          ...settled.outcome,
        };
        this.io.to(room).emit(SOCKET_EVENTS.PREDICTION_SETTLED, settledEvt);

        for (const n of settled.notifications) {
          const personalEvt: PredictionPersonalEvent = {
            prediction: n.prediction,
            newTotalPoints: n.newTotalPoints,
            currentStreak: n.currentStreak,
          };
          this.io.to(`user:${n.userId}`).emit(SOCKET_EVENTS.PREDICTION_PERSONAL, personalEvt);
        }

        const top = await syncLeaderboardRedis(matchId);
        const lbEvt: LeaderboardUpdateEvent = { matchId, top: top.slice(0, 20) };
        this.io.to(room).emit(SOCKET_EVENTS.LEADERBOARD_UPDATE, lbEvt);
      }

      if (nextStatus !== 'LIVE') {
        const statusEvt: MatchStatusEvent = {
          matchId,
          cycleNumber,
          status: nextStatus,
          simEnabled: h.match.simEnabled,
          simIntervalMs: h.match.simIntervalMs,
          resultText,
        };
        this.io.to(room).emit(SOCKET_EVENTS.MATCH_STATUS, statusEvt);
      }
    }

    void this.generateAndEmitCommentary({
      matchId,
      cycleNumber,
      ballId: createdBall._id,
      seq: nextSeq,
      battingTeam: battingTeam.name,
      bowlingTeam: bowlingTeam.name,
      overLabel: ballDTO.overLabel,
      batterName: ballDTO.batterName,
      bowlerName: ballDTO.bowlerName,
      runsOffBat: ballDTO.runsOffBat,
      extraType: ballDTO.extraType,
      extraRuns: ballDTO.extraRuns,
      totalRuns: ballDTO.totalRuns,
      isFour: ballDTO.isFour,
      isSix: ballDTO.isSix,
      isWicket: ballDTO.isWicket,
      wicketType: ballDTO.wicketType,
      dismissedPlayerName: ballDTO.dismissedPlayerName,
      scoreAfter: ballDTO.scoreAfter,
      wicketsAfter: ballDTO.wicketsAfter,
      target: inn.target,
    });

    return ballDTO;
  }

  private async generateAndEmitCommentary(
    params: Parameters<typeof generateBallCommentary>[0] & {
      matchId: string;
      cycleNumber: number;
      ballId: string;
      seq: number;
    }
  ): Promise<void> {
    // In-memory duplicate guard prevents overlapping requests for the same ball
    if (this.commentaryInFlight.has(params.ballId)) return;
    this.commentaryInFlight.add(params.ballId);

    try {
      // Persistent duplicate guard before calling Gemini
      const alreadyExists = await CommentaryModel.exists({ ballId: params.ballId });
      if (alreadyExists) return;

      // Bounded concurrency guard prevents pending Gemini requests from accumulating
      const atCapacity = this.commentaryInFlight.size > env.GEMINI_COMMENTARY_MAX_CONCURRENT;
      const result = atCapacity
        ? { text: buildFallbackCommentary(params), source: 'FALLBACK' as const, latencyMs: 0 }
        : await generateBallCommentary(params);

      if (atCapacity) {
        logger.debug(
          { ballId: params.ballId, inFlight: this.commentaryInFlight.size },
          'Commentary concurrency cap reached — using deterministic fallback'
        );
      }

      // Atomic insert-only: returns null if this call created the document,
      // or the existing document if another worker raced ahead.
      const prior = await CommentaryModel.findOneAndUpdate(
        { ballId: params.ballId },
        {
          $setOnInsert: {
            ballId: params.ballId,
            text: result.text,
            source: result.source,
          },
        },
        { upsert: true, new: false }
      ).lean();

      if (prior) return;

      await invalidateMatchCache(params.matchId);

      await publishRealtimeEvent({
        type: 'ball_commentary',
        matchId: params.matchId,
        cycleNumber: params.cycleNumber,
        ballId: params.ballId,
        seq: params.seq,
        text: result.text,
        source: result.source,
        timestamp: new Date().toISOString(),
      });

      if (this.io) {
        const evt: BallCommentaryEvent = {
          matchId: params.matchId,
          cycleNumber: params.cycleNumber,
          ballId: params.ballId,
          seq: params.seq,
          text: result.text,
          source: result.source,
        };
        this.io.to(`match:${params.matchId}`).emit(SOCKET_EVENTS.BALL_COMMENTARY, evt);
      }
    } catch (err) {
      logger.debug({ err }, 'Commentary persist/emit failed');
    } finally {
      this.commentaryInFlight.delete(params.ballId);
    }
  }

  async broadcastSnapshotAndStatus(matchId: string): Promise<void> {
    if (!this.io) return;
    const snapshot = await buildMatchSnapshot(matchId, { bypassCache: true });
    const room = `match:${matchId}`;
    this.io.to(room).emit(SOCKET_EVENTS.MATCH_SNAPSHOT, snapshot);
    const statusEvt: MatchStatusEvent = {
      matchId,
      cycleNumber: snapshot.match.cycleNumber,
      status: snapshot.match.status,
      simEnabled: snapshot.match.simEnabled,
      simIntervalMs: snapshot.match.simIntervalMs,
      resultText: snapshot.match.resultText,
    };
    this.io.to(room).emit(SOCKET_EVENTS.MATCH_STATUS, statusEvt);
  }
}

export const simulator = new MatchSimulatorManager();
