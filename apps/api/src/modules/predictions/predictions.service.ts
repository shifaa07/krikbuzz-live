import {
  bucketForOverRuns,
  OVER_RUNS_BUCKETS,
  type LeaderboardEntryDTO,
  type PredictionKind,
  type PredictionRecordDTO,
  type PredictionStatus,
} from '@krikbuzz/shared';
import {
  BallModel,
  InningsModel,
  LeaderboardEntryModel,
  MatchModel,
  PredictionModel,
  UserModel,
} from '../../models/index.js';
import { redis, isRedisAvailable } from '../../config/redis.js';
import { AppError } from '../../middleware/error-handler.js';

export interface OverOutcomeStats {
  runsInOver: number;
  wicketsInOver: number;
  foursInOver: number;
  sixesInOver: number;
}

export interface PredictionEvaluation {
  outcome: 'EXACT' | 'ADJACENT' | 'INCORRECT';
  won: boolean;
  isExact: boolean;
  pointsAwarded: number;
  actualBucket: string;
}

/**
 * Exact Phase 4 scoring rules for next-over total runs:
 * - Exact bucket (0-5, 6-10, 11+): 10 points
 * - Adjacent bucket (0-5 <-> 6-10 or 6-10 <-> 11+): 3 points
 * - Incorrect bucket (0-5 <-> 11+): 0 points
 */
export function evaluatePredictionChoice(
  kind: PredictionKind,
  choice: string,
  stats: OverOutcomeStats
): PredictionEvaluation {
  if (kind === 'OVER_RUNS_BUCKET') {
    const actualBucket = bucketForOverRuns(stats.runsInOver);
    const pickedIdx = OVER_RUNS_BUCKETS.indexOf(choice as (typeof OVER_RUNS_BUCKETS)[number]);
    const actualIdx = OVER_RUNS_BUCKETS.indexOf(actualBucket);

    if (pickedIdx === actualIdx) {
      return {
        outcome: 'EXACT',
        won: true,
        isExact: true,
        pointsAwarded: 10,
        actualBucket,
      };
    }

    if (pickedIdx !== -1 && Math.abs(pickedIdx - actualIdx) === 1) {
      return {
        outcome: 'ADJACENT',
        won: true,
        isExact: false,
        pointsAwarded: 3,
        actualBucket,
      };
    }

    return {
      outcome: 'INCORRECT',
      won: false,
      isExact: false,
      pointsAwarded: 0,
      actualBucket,
    };
  }

  if (kind === 'WICKET_IN_OVER') {
    const happened = stats.wicketsInOver > 0 ? 'YES' : 'NO';
    const isExact = choice === happened;
    return {
      outcome: isExact ? 'EXACT' : 'INCORRECT',
      won: isExact,
      isExact,
      pointsAwarded: isExact ? 10 : 0,
      actualBucket: happened,
    };
  }

  const has4 = stats.foursInOver > 0;
  const has6 = stats.sixesInOver > 0;
  const actual = has4 && has6 ? 'BOTH' : has4 ? 'FOUR_ONLY' : has6 ? 'SIX_ONLY' : 'NONE';
  const isExact = choice === actual;
  return {
    outcome: isExact ? 'EXACT' : 'INCORRECT',
    won: isExact,
    isExact,
    pointsAwarded: isExact ? 10 : 0,
    actualBucket: actual,
  };
}

/**
 * Standard competition ranking (1, 1, 3) for ties on (totalPoints, correctCount).
 */
export function assignTiedRanks<
  T extends { totalPoints: number; correctCount: number },
>(rows: T[]): Array<T & { rank: number }> {
  let prevPoints: number | null = null;
  let prevCorrect: number | null = null;
  let prevRank = 0;

  return rows.map((row, idx) => {
    if (row.totalPoints === prevPoints && row.correctCount === prevCorrect) {
      return { ...row, rank: prevRank };
    }
    const rank = idx + 1;
    prevPoints = row.totalPoints;
    prevCorrect = row.correctCount;
    prevRank = rank;
    return { ...row, rank };
  });
}

function leaderboardKey(matchId: string): string {
  return `lb:${matchId}`;
}

/**
 * Match-specific leaderboard computed via MongoDB aggregation pipeline with tie handling.
 */
export async function syncLeaderboardRedis(matchId: string): Promise<LeaderboardEntryDTO[]> {
  let rawRows: Array<{
    userId: string;
    username: string;
    totalPoints: number;
    correctCount: number;
    totalPredictions: number;
    currentStreak: number;
    bestStreak: number;
  }>;

  if (typeof LeaderboardEntryModel.aggregate === 'function') {
    rawRows = await LeaderboardEntryModel.aggregate([
      { $match: { matchId } },
      { $sort: { totalPoints: -1, correctCount: -1, totalPredictions: 1, updatedAt: 1 } },
      { $limit: 100 },
      {
        $lookup: {
          from: 'users',
          localField: 'userId',
          foreignField: '_id',
          as: 'userDoc',
        },
      },
      {
        $project: {
          _id: 0,
          userId: 1,
          username: { $ifNull: [{ $arrayElemAt: ['$userDoc.username', 0] }, 'fan'] },
          totalPoints: 1,
          correctCount: 1,
          totalPredictions: 1,
          currentStreak: 1,
          bestStreak: 1,
        },
      },
    ]);
  } else {
    // Fallback for lightweight unit-test doubles without aggregate()
    const rows = await LeaderboardEntryModel.find({ matchId })
      .sort({ totalPoints: -1, correctCount: -1, totalPredictions: 1, updatedAt: 1 })
      .limit(100)
      .lean();
    const userIds = rows.map((r) => r.userId);
    const users = userIds.length
      ? await UserModel.find({ _id: { $in: userIds } }).select('_id username').lean()
      : [];
    const usernameById = new Map(users.map((u) => [u._id, u.username]));
    rawRows = rows.map((r) => ({
      userId: r.userId,
      username: usernameById.get(r.userId) ?? 'fan',
      totalPoints: r.totalPoints,
      correctCount: r.correctCount,
      totalPredictions: r.totalPredictions,
      currentStreak: r.currentStreak,
      bestStreak: r.bestStreak,
    }));
  }

  if (isRedisAvailable() && rawRows.length > 0) {
    try {
      const key = leaderboardKey(matchId);
      const tx = redis.multi();
      tx.del(key);
      for (const row of rawRows) {
        tx.zadd(key, row.totalPoints, row.userId);
      }
      tx.expire(key, 3600);
      await tx.exec();
    } catch {
      // Non-fatal
    }
  }

  return assignTiedRanks(rawRows).map((row) => ({
    rank: row.rank,
    userId: row.userId,
    username: row.username,
    totalPoints: row.totalPoints,
    correctCount: row.correctCount,
    totalPredictions: row.totalPredictions,
    accuracy:
      row.totalPredictions > 0
        ? Math.round((row.correctCount / row.totalPredictions) * 100)
        : 0,
    currentStreak: row.currentStreak,
    bestStreak: row.bestStreak,
  }));
}

export async function getLeaderboard(matchId: string, limit = 25): Promise<LeaderboardEntryDTO[]> {
  const entries = await syncLeaderboardRedis(matchId);
  return entries.slice(0, Math.min(100, Math.max(1, limit)));
}

/**
 * Strictly enforces ONE prediction per user, match, cycle, innings, and target over.
 * Rejects late predictions (409 OVER_LOCKED) and duplicate predictions (409 DUPLICATE_PREDICTION).
 */
export async function submitPrediction(params: {
  userId: string;
  matchId: string;
  inningsNumber: number;
  targetOverNumber: number;
  kind: PredictionKind;
  choice: string;
}): Promise<PredictionRecordDTO> {
  const match = await MatchModel.findById(params.matchId).lean();
  if (!match) {
    throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found');
  }
  if (match.status !== 'LIVE') {
    throw new AppError(409, 'MATCH_NOT_LIVE', 'Predictions are only open while the match is live');
  }
  if (params.inningsNumber !== match.currentInningsNumber) {
    throw new AppError(409, 'INVALID_INNINGS', 'Predictions must target the active innings');
  }
  if (params.targetOverNumber >= match.oversLimit) {
    throw new AppError(400, 'INVALID_OVER', 'Target over exceeds match overs limit');
  }

  const innings = await InningsModel.findOne({
    matchId: match._id,
    cycleNumber: match.cycleNumber,
    inningsNumber: params.inningsNumber,
  }).lean();

  if (!innings || innings.completed) {
    throw new AppError(409, 'INNINGS_CLOSED', 'Current innings is already complete');
  }

  const currentOver = Math.floor(innings.legalBalls / 6);
  if (params.targetOverNumber <= currentOver) {
    throw new AppError(
      409,
      'OVER_LOCKED',
      `Over ${params.targetOverNumber + 1} has already started and is locked for predictions.`
    );
  }

  const existing = await PredictionModel.findOne({
    userId: params.userId,
    matchId: match._id,
    cycleNumber: match.cycleNumber,
    inningsNumber: params.inningsNumber,
    targetOverNumber: params.targetOverNumber,
  }).lean();

  if (existing) {
    throw new AppError(
      409,
      'DUPLICATE_PREDICTION',
      `You already submitted a prediction for Over ${params.targetOverNumber + 1}.`
    );
  }

  try {
    const created = await PredictionModel.create({
      userId: params.userId,
      matchId: match._id,
      cycleNumber: match.cycleNumber,
      inningsNumber: params.inningsNumber,
      targetOverNumber: params.targetOverNumber,
      kind: params.kind,
      choice: params.choice,
      status: 'PENDING',
      pointsAwarded: 0,
      lockedAtOver: null,
      actualRuns: null,
      actualBucket: null,
      outcome: null,
      settledAt: null,
    });
    return toPredictionDTO(created);
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && (err as { code?: number }).code === 11000) {
      throw new AppError(
        409,
        'DUPLICATE_PREDICTION',
        `You already submitted a prediction for Over ${params.targetOverNumber + 1}.`
      );
    }
    throw err;
  }
}

export async function getUserPredictions(userId: string, matchId: string): Promise<PredictionRecordDTO[]> {
  const rows = await PredictionModel.find({ userId, matchId })
    .sort({ createdAt: -1 })
    .limit(40)
    .lean();
  return rows.map(toPredictionDTO);
}

export async function lockPredictionsForOver(params: {
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  overNumber: number;
}): Promise<number> {
  const res = await PredictionModel.updateMany(
    {
      matchId: params.matchId,
      cycleNumber: params.cycleNumber,
      inningsNumber: params.inningsNumber,
      targetOverNumber: params.overNumber,
      status: 'PENDING',
    },
    { $set: { status: 'LOCKED', lockedAtOver: params.overNumber } }
  );
  return res.modifiedCount ?? 0;
}

export interface SettledUserNotification {
  userId: string;
  prediction: PredictionRecordDTO;
  newTotalPoints: number;
  currentStreak: number;
}

/**
 * Idempotent settlement: uses atomic conditional `findOneAndUpdate` matching
 * `status: { $in: ['PENDING', 'LOCKED'] }`. Even if called concurrently or
 * repeatedly, each prediction is scored and added to the leaderboard STRICTLY ONCE.
 */
export async function settlePredictionsForOver(params: {
  matchId: string;
  cycleNumber: number;
  inningsId: string;
  inningsNumber: number;
  overNumber: number;
}): Promise<{ outcome: OverOutcomeStats; actualBucket: string; notifications: SettledUserNotification[] }> {
  const overBalls = await BallModel.find({
    inningsId: params.inningsId,
    overNumber: params.overNumber,
  })
    .select('totalRuns isWicket isFour isSix')
    .lean();

  const outcome: OverOutcomeStats = {
    runsInOver: overBalls.reduce((s, b) => s + b.totalRuns, 0),
    wicketsInOver: overBalls.filter((b) => b.isWicket).length,
    foursInOver: overBalls.filter((b) => b.isFour).length,
    sixesInOver: overBalls.filter((b) => b.isSix).length,
  };
  const actualBucket = bucketForOverRuns(outcome.runsInOver);

  const pending = await PredictionModel.find({
    matchId: params.matchId,
    cycleNumber: params.cycleNumber,
    inningsNumber: params.inningsNumber,
    targetOverNumber: params.overNumber,
    status: { $in: ['PENDING', 'LOCKED'] },
  }).lean();

  const notifications: SettledUserNotification[] = [];
  const now = new Date();

  for (const pred of pending) {
    const evalResult = evaluatePredictionChoice(pred.kind, pred.choice, outcome);

    // Atomic claim: succeeds for AT MOST ONE caller per prediction
    const updatedPred = await PredictionModel.findOneAndUpdate(
      { _id: pred._id, status: { $in: ['PENDING', 'LOCKED'] } },
      {
        $set: {
          status: evalResult.won ? 'WON' : 'LOST',
          pointsAwarded: evalResult.pointsAwarded,
          actualRuns: outcome.runsInOver,
          actualBucket: evalResult.actualBucket,
          outcome: evalResult.outcome,
          settledAt: now,
        },
      },
      { new: true }
    ).lean();

    if (!updatedPred) {
      // Already settled by another job/worker — skip leaderboard increment!
      continue;
    }

    const existingLb = await LeaderboardEntryModel.findOne({
      userId: pred.userId,
      matchId: params.matchId,
    }).lean();

    const newStreak = evalResult.isExact ? (existingLb?.currentStreak ?? 0) + 1 : 0;

    const lb = await LeaderboardEntryModel.findOneAndUpdate(
      { userId: pred.userId, matchId: params.matchId },
      {
        $inc: {
          totalPoints: evalResult.pointsAwarded,
          correctCount: evalResult.isExact ? 1 : 0,
          totalPredictions: 1,
        },
        $set: {
          currentStreak: newStreak,
          bestStreak: Math.max(existingLb?.bestStreak ?? 0, newStreak),
        },
      },
      { upsert: true, new: true }
    ).lean();

    notifications.push({
      userId: pred.userId,
      prediction: toPredictionDTO(updatedPred),
      newTotalPoints: lb?.totalPoints ?? evalResult.pointsAwarded,
      currentStreak: lb?.currentStreak ?? newStreak,
    });
  }

  return { outcome, actualBucket, notifications };
}

export async function voidRemainingInningsPredictions(params: {
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
}): Promise<void> {
  await PredictionModel.updateMany(
    {
      matchId: params.matchId,
      cycleNumber: params.cycleNumber,
      inningsNumber: params.inningsNumber,
      status: { $in: ['PENDING', 'LOCKED'] },
    },
    { $set: { status: 'VOID', outcome: 'VOID', settledAt: new Date() } }
  );
}

function toPredictionDTO(p: {
  _id: string;
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  targetOverNumber: number;
  kind: PredictionKind;
  choice: string;
  status: PredictionStatus;
  pointsAwarded: number;
  actualRuns?: number | null;
  actualBucket?: string | null;
  outcome?: 'EXACT' | 'ADJACENT' | 'INCORRECT' | 'VOID' | null;
  createdAt: Date;
  settledAt: Date | null;
}): PredictionRecordDTO {
  return {
    id: p._id,
    matchId: p.matchId,
    cycleNumber: p.cycleNumber,
    inningsNumber: p.inningsNumber,
    targetOverNumber: p.targetOverNumber,
    overDisplay: p.targetOverNumber + 1,
    kind: p.kind,
    choice: p.choice,
    status: p.status,
    pointsAwarded: p.pointsAwarded,
    actualRuns: p.actualRuns ?? null,
    actualBucket: p.actualBucket ?? null,
    outcome: p.outcome ?? null,
    createdAt: new Date(p.createdAt).toISOString(),
    settledAt: p.settledAt ? new Date(p.settledAt).toISOString() : null,
  };
}
