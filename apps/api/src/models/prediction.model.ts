import crypto from 'node:crypto';
import mongoose, { Schema, type Model } from 'mongoose';
import type { PredictionKind, PredictionStatus } from '@krikbuzz/shared';

export interface IPrediction {
  _id: string;
  userId: string;
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  targetOverNumber: number;
  kind: PredictionKind;
  choice: string;
  lockedAtOver: number | null;
  status: PredictionStatus;
  pointsAwarded: number;
  actualRuns: number | null;
  actualBucket: string | null;
  outcome: 'EXACT' | 'ADJACENT' | 'INCORRECT' | 'VOID' | null;
  settledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const predictionSchema = new Schema<IPrediction>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    userId: { type: String, ref: 'User', required: true },
    matchId: { type: String, ref: 'Match', required: true },
    cycleNumber: { type: Number, default: 1, min: 1, required: true },
    inningsNumber: { type: Number, required: true, min: 1, max: 2 },
    targetOverNumber: { type: Number, required: true, min: 0, max: 49 },
    kind: {
      type: String,
      enum: ['OVER_RUNS_BUCKET', 'WICKET_IN_OVER', 'BOUNDARY_IN_OVER'],
      default: 'OVER_RUNS_BUCKET',
      required: true,
    },
    choice: { type: String, required: true, trim: true, maxlength: 20 },
    lockedAtOver: { type: Number, default: null },
    status: {
      type: String,
      enum: ['PENDING', 'LOCKED', 'WON', 'LOST', 'VOID'],
      default: 'PENDING',
      required: true,
    },
    pointsAwarded: { type: Number, default: 0, min: 0 },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, default: null },
    outcome: {
      type: String,
      enum: ['EXACT', 'ADJACENT', 'INCORRECT', 'VOID', null],
      default: null,
    },
    settledAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false }
);

// Enforces strictly ONE prediction per user, match, cycle, innings, and over
predictionSchema.index(
  { userId: 1, matchId: 1, cycleNumber: 1, inningsNumber: 1, targetOverNumber: 1 },
  { unique: true, name: 'unique_prediction_per_user_match_innings_over' }
);
predictionSchema.index({
  matchId: 1,
  cycleNumber: 1,
  inningsNumber: 1,
  targetOverNumber: 1,
  status: 1,
});
predictionSchema.index({ userId: 1, matchId: 1, createdAt: -1 });

export const PredictionModel: Model<IPrediction> =
  mongoose.models.Prediction || mongoose.model<IPrediction>('Prediction', predictionSchema);

export interface ILeaderboardEntry {
  _id: string;
  userId: string;
  matchId: string;
  totalPoints: number;
  correctCount: number;
  totalPredictions: number;
  currentStreak: number;
  bestStreak: number;
  updatedAt: Date;
}

const leaderboardEntrySchema = new Schema<ILeaderboardEntry>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    userId: { type: String, ref: 'User', required: true },
    matchId: { type: String, ref: 'Match', required: true },
    totalPoints: { type: Number, default: 0, min: 0 },
    correctCount: { type: Number, default: 0, min: 0 },
    totalPredictions: { type: Number, default: 0, min: 0 },
    currentStreak: { type: Number, default: 0, min: 0 },
    bestStreak: { type: Number, default: 0, min: 0 },
  },
  { timestamps: { createdAt: false, updatedAt: true }, versionKey: false }
);

leaderboardEntrySchema.index({ userId: 1, matchId: 1 }, { unique: true });
leaderboardEntrySchema.index({ matchId: 1, totalPoints: -1, correctCount: -1, updatedAt: 1 });

export const LeaderboardEntryModel: Model<ILeaderboardEntry> =
  mongoose.models.LeaderboardEntry ||
  mongoose.model<ILeaderboardEntry>('LeaderboardEntry', leaderboardEntrySchema);

