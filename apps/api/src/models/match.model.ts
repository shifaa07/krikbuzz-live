import crypto from 'node:crypto';
import mongoose, { Schema, type Model } from 'mongoose';
import type { MatchStatus, TossDecision } from '@krikbuzz/shared';

export interface ITeam {
  _id: string;
  code: string;
  name: string;
  shortName: string;
  flagCode: string;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  createdAt: Date;
}

const teamSchema = new Schema<ITeam>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    shortName: { type: String, required: true, trim: true },
    flagCode: { type: String, required: true, uppercase: true, trim: true },
    primaryHex: { type: String, required: true },
    secondaryHex: { type: String, required: true },
    accentHex: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false }
);

export const TeamModel: Model<ITeam> =
  mongoose.models.Team || mongoose.model<ITeam>('Team', teamSchema);

export interface IPlayer {
  _id: string;
  teamId: string;
  fullName: string;
  shortName: string;
  role: 'BAT' | 'BOWL' | 'ALL' | 'WK';
  battingOrder: number;
  bowlingStyle: string | null;
}

const playerSchema = new Schema<IPlayer>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    teamId: { type: String, ref: 'Team', required: true },
    fullName: { type: String, required: true, trim: true },
    shortName: { type: String, required: true, trim: true },
    role: { type: String, enum: ['BAT', 'BOWL', 'ALL', 'WK'], required: true },
    battingOrder: { type: Number, required: true, min: 1, max: 15 },
    bowlingStyle: { type: String, default: null },
  },
  { versionKey: false }
);

playerSchema.index({ teamId: 1, fullName: 1 }, { unique: true });
playerSchema.index({ teamId: 1, battingOrder: 1 });

export const PlayerModel: Model<IPlayer> =
  mongoose.models.Player || mongoose.model<IPlayer>('Player', playerSchema);

export interface IMatch {
  _id: string;
  slug: string;
  seriesName: string;
  format: string;
  oversLimit: number;
  venue: string;
  scheduledAt: Date;
  status: MatchStatus;
  cycleNumber: number;
  teamAId: string;
  teamBId: string;
  tossWinnerTeamId: string | null;
  tossDecision: TossDecision | null;
  currentInningsNumber: number;
  lastSeq: number;
  simEnabled: boolean;
  simIntervalMs: number;
  resultText: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const matchSchema = new Schema<IMatch>(
  {
    _id: { type: String, required: true }, // Allows stable IDs such as "demo"
    slug: { type: String, required: true, unique: true, trim: true },
    seriesName: { type: String, required: true, trim: true },
    format: { type: String, default: 'T20', required: true },
    oversLimit: { type: Number, default: 20, min: 1, max: 50, required: true },
    venue: { type: String, required: true, trim: true },
    scheduledAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ['UPCOMING', 'LIVE', 'INNINGS_BREAK', 'COMPLETED', 'PAUSED'],
      default: 'LIVE',
      required: true,
    },
    cycleNumber: { type: Number, default: 1, min: 1, required: true },
    teamAId: { type: String, ref: 'Team', required: true },
    teamBId: { type: String, ref: 'Team', required: true },
    tossWinnerTeamId: { type: String, ref: 'Team', default: null },
    tossDecision: { type: String, enum: ['BAT', 'BOWL', null], default: null },
    currentInningsNumber: { type: Number, default: 1, min: 1, max: 2, required: true },
    lastSeq: { type: Number, default: 0, min: 0, required: true },
    simEnabled: { type: Boolean, default: true, required: true },
    simIntervalMs: { type: Number, default: 3000, min: 1000, max: 30000, required: true },
    resultText: { type: String, default: null },
  },
  { timestamps: true, versionKey: false }
);

matchSchema.index({ status: 1 });
matchSchema.index({ createdAt: 1 });

export const MatchModel: Model<IMatch> =
  mongoose.models.Match || mongoose.model<IMatch>('Match', matchSchema);

export interface IInnings {
  _id: string;
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  battingTeamId: string;
  bowlingTeamId: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  extrasTotal: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  target: number | null;
  strikerId: string | null;
  nonStrikerId: string | null;
  currentBowlerId: string | null;
  freeHit: boolean;
  partnershipRuns: number;
  partnershipBalls: number;
  completed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const inningsSchema = new Schema<IInnings>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    matchId: { type: String, ref: 'Match', required: true },
    cycleNumber: { type: Number, default: 1, min: 1, required: true },
    inningsNumber: { type: Number, required: true, min: 1, max: 2 },
    battingTeamId: { type: String, ref: 'Team', required: true },
    bowlingTeamId: { type: String, ref: 'Team', required: true },
    runs: { type: Number, default: 0, min: 0 },
    wickets: { type: Number, default: 0, min: 0, max: 10 },
    legalBalls: { type: Number, default: 0, min: 0 },
    extrasTotal: { type: Number, default: 0, min: 0 },
    wides: { type: Number, default: 0, min: 0 },
    noBalls: { type: Number, default: 0, min: 0 },
    byes: { type: Number, default: 0, min: 0 },
    legByes: { type: Number, default: 0, min: 0 },
    target: { type: Number, default: null },
    strikerId: { type: String, ref: 'Player', default: null },
    nonStrikerId: { type: String, ref: 'Player', default: null },
    currentBowlerId: { type: String, ref: 'Player', default: null },
    freeHit: { type: Boolean, default: false },
    partnershipRuns: { type: Number, default: 0, min: 0 },
    partnershipBalls: { type: Number, default: 0, min: 0 },
    completed: { type: Boolean, default: false },
  },
  { timestamps: true, versionKey: false }
);

inningsSchema.index({ matchId: 1, cycleNumber: 1, inningsNumber: 1 }, { unique: true });
inningsSchema.index({ matchId: 1, cycleNumber: 1 });

export const InningsModel: Model<IInnings> =
  mongoose.models.Innings || mongoose.model<IInnings>('Innings', inningsSchema);

