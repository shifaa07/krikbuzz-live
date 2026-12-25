import crypto from 'node:crypto';
import mongoose, { Schema, type Model } from 'mongoose';
import type { AiSource, AskCategory } from '@krikbuzz/shared';

export interface IAskAiLog {
  _id: string;
  matchId: string;
  userId: string;
  question: string;
  answer: string;
  category: AskCategory | null;
  groundedBallSeq: number;
  citedFacts: string[];
  source: AiSource;
  latencyMs: number;
  createdAt: Date;
}

const askAiLogSchema = new Schema<IAskAiLog>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    matchId: { type: String, ref: 'Match', required: true },
    userId: { type: String, ref: 'User', required: true },
    question: { type: String, required: true, maxlength: 300 },
    answer: { type: String, required: true, maxlength: 1400 },
    category: {
      type: String,
      enum: ['LIVE_MATCH', 'GENERAL_CRICKET', 'MATCH_AND_CRICKET', 'OUT_OF_SCOPE', null],
      default: null,
    },
    groundedBallSeq: { type: Number, required: true, min: 0 },
    citedFacts: { type: [String], default: [] },
    source: { type: String, enum: ['GEMINI', 'FALLBACK'], default: 'FALLBACK', required: true },
    latencyMs: { type: Number, required: true, min: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

askAiLogSchema.index({ matchId: 1, userId: 1, createdAt: -1 });

export const AskAiLogModel: Model<IAskAiLog> =
  mongoose.models.AskAiLog || mongoose.model<IAskAiLog>('AskAiLog', askAiLogSchema);

export type SimulationAuditAction =
  | 'START'
  | 'PAUSE'
  | 'STEP'
  | 'BURST'
  | 'RESET'
  | 'SET_INTERVAL'
  | 'MODERATION';

export interface ISimulationAuditLog {
  _id: string;
  matchId: string;
  actorUserId: string | null;
  action: SimulationAuditAction;
  payload: Record<string, unknown>;
  createdAt: Date;
}

const simulationAuditLogSchema = new Schema<ISimulationAuditLog>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    matchId: { type: String, ref: 'Match', required: true },
    actorUserId: { type: String, ref: 'User', default: null },
    action: {
      type: String,
      enum: ['START', 'PAUSE', 'STEP', 'BURST', 'RESET', 'SET_INTERVAL', 'MODERATION'],
      required: true,
    },
    payload: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

simulationAuditLogSchema.index({ matchId: 1, createdAt: -1 });

export const SimulationAuditLogModel: Model<ISimulationAuditLog> =
  mongoose.models.SimulationAuditLog ||
  mongoose.model<ISimulationAuditLog>('SimulationAuditLog', simulationAuditLogSchema);

export interface ISimulatorLock {
  _id: string;
  ownerId: string;
  expiresAt: Date;
  updatedAt: Date;
}

const simulatorLockSchema = new Schema<ISimulatorLock>(
  {
    _id: { type: String, required: true }, // e.g. "lock:sim:demo"
    ownerId: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: false, updatedAt: true }, versionKey: false }
);

// Automatically cleans up abandoned locks after expiry
simulatorLockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SimulatorLockModel: Model<ISimulatorLock> =
  mongoose.models.SimulatorLock ||
  mongoose.model<ISimulatorLock>('SimulatorLock', simulatorLockSchema);

