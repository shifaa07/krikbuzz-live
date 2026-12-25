export type UserRole = 'FAN' | 'ADMIN';

export type MatchStatus =
  | 'UPCOMING'
  | 'LIVE'
  | 'INNINGS_BREAK'
  | 'COMPLETED'
  | 'PAUSED';

export type TossDecision = 'BAT' | 'BOWL';

export type ExtraType = 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';

export type WicketType =
  | 'BOWLED'
  | 'CAUGHT'
  | 'LBW'
  | 'RUN_OUT'
  | 'STUMPED'
  | 'HIT_WICKET';

export type PredictionKind =
  | 'OVER_RUNS_BUCKET'
  | 'WICKET_IN_OVER'
  | 'BOUNDARY_IN_OVER';

export type PredictionStatus = 'PENDING' | 'LOCKED' | 'WON' | 'LOST' | 'VOID';

export type ModerationStatus = 'APPROVED' | 'FLAGGED' | 'BLOCKED';

export type AiSource = 'GEMINI' | 'FALLBACK';

export interface TeamDTO {
  id: string;
  code: string;
  name: string;
  shortName: string;
  flagCode: string;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
}

export interface PlayerDTO {
  id: string;
  teamId: string;
  fullName: string;
  shortName: string;
  role: 'BAT' | 'BOWL' | 'ALL' | 'WK';
  battingOrder: number;
  bowlingStyle: string | null;
}

export interface BattingStatDTO {
  playerId: string;
  fullName: string;
  shortName: string;
  battingOrder: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isStriker: boolean;
  isNonStriker: boolean;
  isOut: boolean;
  dismissalText: string | null;
}

export interface BowlingStatDTO {
  playerId: string;
  fullName: string;
  shortName: string;
  legalBalls: number;
  oversFormatted: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  economy: number;
  isCurrentBowler: boolean;
}

export interface FallOfWicketDTO {
  wicketNumber: number;
  scoreAtFall: number;
  oversAtFall: string;
  dismissedPlayerId: string;
  dismissedPlayerName: string;
}

export interface InningsSummaryDTO {
  id: string;
  inningsNumber: number;
  battingTeamId: string;
  battingTeamCode: string;
  bowlingTeamId: string;
  bowlingTeamCode: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  oversFormatted: string;
  runRate: number;
  requiredRunRate: number | null;
  target: number | null;
  runsNeeded: number | null;
  ballsRemaining: number | null;
  extrasTotal: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  strikerId: string | null;
  nonStrikerId: string | null;
  currentBowlerId: string | null;
  freeHit: boolean;
  partnershipRuns: number;
  partnershipBalls: number;
  completed: boolean;
}

export interface BallEventDTO {
  id: string;
  matchId: string;
  cycleNumber: number;
  inningsId: string;
  inningsNumber: number;
  seq: number;
  overNumber: number;
  ballInOver: number;
  overLabel: string;
  isLegal: boolean;
  batterId: string;
  batterName: string;
  nonStrikerId: string;
  bowlerId: string;
  bowlerName: string;
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  totalRuns: number;
  isFour: boolean;
  isSix: boolean;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedPlayerId: string | null;
  dismissedPlayerName: string | null;
  scoreAfter: number;
  wicketsAfter: number;
  badgeLabel: string;
  badgeKind: 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'extra';
  commentary: {
    text: string;
    source: AiSource;
  } | null;
  createdAt: string;
}

export interface PartnershipDTO {
  batter1Name: string;
  batter2Name: string;
  runs: number;
  balls: number;
}

export interface PredictionOptionDTO {
  choice: string;
  label: string;
  points: number;
}

export interface OpenPredictionWindowDTO {
  inningsNumber: number;
  targetOverNumber: number;
  overDisplay: number; // 1-based for display
  isOpen: boolean;
  lockReason: string | null;
  ballsUntilLock: number;
  categories: {
    kind: PredictionKind;
    title: string;
    options: PredictionOptionDTO[];
  }[];
}

export interface MatchDTO {
  id: string;
  slug: string;
  seriesName: string;
  format: string;
  oversLimit: number;
  venue: string;
  scheduledAt: string;
  status: MatchStatus;
  cycleNumber: number;
  teamA: TeamDTO;
  teamB: TeamDTO;
  tossWinnerTeamId: string | null;
  tossDecision: TossDecision | null;
  tossSummary: string;
  currentInningsNumber: number;
  lastSeq: number;
  simEnabled: boolean;
  simIntervalMs: number;
  resultText: string | null;
}

export interface MatchSnapshotDTO {
  match: MatchDTO;
  innings: InningsSummaryDTO[];
  activeBatters: BattingStatDTO[];
  activeBowlers: BowlingStatDTO[];
  recentBalls: BallEventDTO[];
  partnership: PartnershipDTO | null;
  viewerCount: number;
  openPredictionWindow: OpenPredictionWindowDTO | null;
  serverTime: string;
}

export interface FullScorecardDTO {
  match: MatchDTO;
  innings: {
    summary: InningsSummaryDTO;
    batting: BattingStatDTO[];
    bowling: BowlingStatDTO[];
    fallOfWickets: FallOfWicketDTO[];
  }[];
}

export interface PredictionRecordDTO {
  id: string;
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  targetOverNumber: number;
  overDisplay: number;
  kind: PredictionKind;
  choice: string;
  status: PredictionStatus;
  pointsAwarded: number;
  actualRuns?: number | null;
  actualBucket?: string | null;
  outcome?: 'EXACT' | 'ADJACENT' | 'INCORRECT' | 'VOID' | null;
  createdAt: string;
  settledAt: string | null;
}

export interface LeaderboardEntryDTO {
  rank: number;
  userId: string;
  username: string;
  totalPoints: number;
  correctCount: number;
  totalPredictions: number;
  accuracy: number;
  currentStreak: number;
  bestStreak: number;
}

export interface ChatMessageDTO {
  id: string;
  matchId: string;
  user: {
    id: string;
    username: string;
    role: UserRole;
  };
  body: string;
  moderationStatus: ModerationStatus;
  createdAt: string;
}

export type AskCategory =
  | 'LIVE_MATCH'
  | 'GENERAL_CRICKET'
  | 'MATCH_AND_CRICKET'
  | 'OUT_OF_SCOPE';

export interface AskAiResponseDTO {
  id: string;
  question: string;
  answer: string;
  category?: AskCategory | null;
  groundedBallSeq: number;
  citations: string[];
  source: AiSource;
  latencyMs: number;
  createdAt: string;
}

export interface ApiSuccess<T> {
  ok: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiError {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

/**
 * Format legal balls count into proper cricket overs notation (e.g. 94 -> "15.4").
 */
export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const overs = Math.floor(safeBalls / 6);
  const rem = safeBalls % 6;
  return `${overs}.${rem}`;
}

export function calcRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function calcStrikeRate(runs: number, balls: number): number {
  if (balls <= 0) return 0;
  return Number(((runs * 100) / balls).toFixed(2));
}

export function calcEconomy(runsConceded: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runsConceded * 6) / legalBalls).toFixed(2));
}

export const OVER_RUNS_BUCKETS = ['0-5', '6-10', '11+'] as const;
export type OverRunsBucket = (typeof OVER_RUNS_BUCKETS)[number];

export function bucketForOverRuns(runs: number): OverRunsBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export const PREDICTION_OPTIONS: Record<PredictionKind, { title: string; options: PredictionOptionDTO[] }> = {
  OVER_RUNS_BUCKET: {
    title: 'Runs in Next Over',
    options: [
      { choice: '0-5', label: '0–5 Runs', points: 10 },
      { choice: '6-10', label: '6–10 Runs', points: 10 },
      { choice: '11+', label: '11+ Runs', points: 10 },
    ],
  },
  WICKET_IN_OVER: {
    title: 'Wicket in Over?',
    options: [
      { choice: 'YES', label: 'Yes (Wicket)', points: 10 },
      { choice: 'NO', label: 'No Wicket', points: 10 },
    ],
  },
  BOUNDARY_IN_OVER: {
    title: 'Boundaries in Over',
    options: [
      { choice: 'NONE', label: 'No Boundary', points: 10 },
      { choice: 'FOUR_ONLY', label: '4 Only', points: 10 },
      { choice: 'SIX_ONLY', label: '6 Only', points: 10 },
      { choice: 'BOTH', label: 'Both 4 & 6', points: 10 },
    ],
  },
};

