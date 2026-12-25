import crypto from 'node:crypto';
import mongoose, { Schema, type Model } from 'mongoose';
import type { AiSource, ExtraType, WicketType } from '@krikbuzz/shared';

export interface IBall {
  _id: string;
  matchId: string;
  cycleNumber: number;
  inningsId: string;
  seq: number;
  overNumber: number;
  ballInOver: number;
  deliveryIndex: number;
  isLegal: boolean;
  batterId: string;
  nonStrikerId: string;
  bowlerId: string;
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  totalRuns: number;
  isFour: boolean;
  isSix: boolean;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedPlayerId: string | null;
  fielderId: string | null;
  scoreAfter: number;
  wicketsAfter: number;
  createdAt: Date;
}

const ballSchema = new Schema<IBall>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    matchId: { type: String, ref: 'Match', required: true },
    cycleNumber: { type: Number, default: 1, min: 1, required: true },
    inningsId: { type: String, ref: 'Innings', required: true },
    seq: { type: Number, required: true, min: 1 },
    overNumber: { type: Number, required: true, min: 0 },
    ballInOver: { type: Number, required: true, min: 0, max: 6 },
    deliveryIndex: { type: Number, required: true, min: 1 },
    isLegal: { type: Boolean, default: true, required: true },
    batterId: { type: String, ref: 'Player', required: true },
    nonStrikerId: { type: String, ref: 'Player', required: true },
    bowlerId: { type: String, ref: 'Player', required: true },
    runsOffBat: { type: Number, default: 0, min: 0, max: 7 },
    extraType: {
      type: String,
      enum: ['NONE', 'WIDE', 'NO_BALL', 'BYE', 'LEG_BYE'],
      default: 'NONE',
      required: true,
    },
    extraRuns: { type: Number, default: 0, min: 0 },
    totalRuns: { type: Number, default: 0, min: 0 },
    isFour: { type: Boolean, default: false },
    isSix: { type: Boolean, default: false },
    isWicket: { type: Boolean, default: false },
    wicketType: {
      type: String,
      enum: ['BOWLED', 'CAUGHT', 'LBW', 'RUN_OUT', 'STUMPED', 'HIT_WICKET', null],
      default: null,
    },
    dismissedPlayerId: { type: String, ref: 'Player', default: null },
    fielderId: { type: String, ref: 'Player', default: null },
    scoreAfter: { type: Number, required: true, min: 0 },
    wicketsAfter: { type: Number, required: true, min: 0, max: 10 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

// Enforces strictly unique, monotonically increasing ball sequence per match cycle
ballSchema.index({ matchId: 1, cycleNumber: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, cycleNumber: 1, overNumber: 1 });
ballSchema.index({ inningsId: 1, seq: 1 });

export const BallModel: Model<IBall> =
  mongoose.models.Ball || mongoose.model<IBall>('Ball', ballSchema);

export interface ICommentary {
  _id: string;
  ballId: string;
  text: string;
  source: AiSource;
  tone: string | null;
  createdAt: Date;
}

const commentarySchema = new Schema<ICommentary>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    ballId: { type: String, ref: 'Ball', required: true, unique: true },
    text: { type: String, required: true, maxlength: 400 },
    source: { type: String, enum: ['GEMINI', 'FALLBACK'], default: 'FALLBACK', required: true },
    tone: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

export const CommentaryModel: Model<ICommentary> =
  mongoose.models.Commentary || mongoose.model<ICommentary>('Commentary', commentarySchema);

export interface IFallOfWicket {
  _id: string;
  inningsId: string;
  wicketNumber: number;
  scoreAtFall: number;
  oversAtFall: string;
  dismissedPlayerId: string;
  ballId: string;
  createdAt: Date;
}

const fallOfWicketSchema = new Schema<IFallOfWicket>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    inningsId: { type: String, ref: 'Innings', required: true },
    wicketNumber: { type: Number, required: true, min: 1, max: 10 },
    scoreAtFall: { type: Number, required: true, min: 0 },
    oversAtFall: { type: String, required: true },
    dismissedPlayerId: { type: String, ref: 'Player', required: true },
    ballId: { type: String, ref: 'Ball', required: true, unique: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

fallOfWicketSchema.index({ inningsId: 1, wicketNumber: 1 }, { unique: true });

export const FallOfWicketModel: Model<IFallOfWicket> =
  mongoose.models.FallOfWicket ||
  mongoose.model<IFallOfWicket>('FallOfWicket', fallOfWicketSchema);

