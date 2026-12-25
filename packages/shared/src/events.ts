import type {
  AiSource,
  BallEventDTO,
  ChatMessageDTO,
  LeaderboardEntryDTO,
  MatchSnapshotDTO,
  MatchStatus,
  OpenPredictionWindowDTO,
  PartnershipDTO,
  PredictionRecordDTO,
} from './cricket-types.js';

export const SOCKET_EVENTS = {
  // Client -> Server
  MATCH_JOIN: 'match:join',
  MATCH_LEAVE: 'match:leave',
  MATCH_REPLAY: 'match:replay',
  CHAT_SEND: 'chat:send',

  // Server -> Client
  MATCH_SNAPSHOT: 'match:snapshot',
  MATCH_REPLAY_BATCH: 'match:replay_batch',
  MATCH_STATUS: 'match:status',
  BALL_NEW: 'ball:new',
  BALL_COMMENTARY: 'ball:commentary',
  PREDICTION_LOCKED: 'prediction:locked',
  PREDICTION_SETTLED: 'prediction:settled',
  PREDICTION_PERSONAL: 'prediction:personal',
  LEADERBOARD_UPDATE: 'leaderboard:update',
  CHAT_MESSAGE: 'chat:message',
  CHAT_REJECTED: 'chat:rejected',
  CHAT_DELETED: 'chat:deleted',
  PRESENCE_COUNT: 'presence:count',
} as const;

export interface MatchJoinPayload {
  matchId: string;
  lastCycleNumber?: number;
  lastSeq?: number;
}

export interface MatchReplayPayload {
  matchId: string;
  cycleNumber: number;
  fromSeq: number;
}

export interface ChatSendPayload {
  matchId: string;
  clientMsgId: string;
  body: string;
}

export interface MatchReplayBatchEvent {
  matchId: string;
  cycleNumber: number;
  balls: BallEventDTO[];
  fromSeq: number;
  toSeq: number;
  hasMore: boolean;
}

export interface BallNewEvent {
  matchId: string;
  cycleNumber: number;
  seq: number;
  ball: BallEventDTO;
  snapshot: MatchSnapshotDTO;
  partnership: PartnershipDTO | null;
  openPredictionWindow: OpenPredictionWindowDTO | null;
}

export interface BallCommentaryEvent {
  matchId: string;
  cycleNumber: number;
  ballId: string;
  seq: number;
  text: string;
  source: AiSource;
}

export interface MatchStatusEvent {
  matchId: string;
  cycleNumber: number;
  status: MatchStatus;
  simEnabled: boolean;
  simIntervalMs: number;
  resultText: string | null;
}

export interface PredictionLockedEvent {
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  overNumber: number;
}

export interface PredictionSettledEvent {
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  overNumber: number;
  runsInOver: number;
  wicketsInOver: number;
  foursInOver: number;
  sixesInOver: number;
}

export interface PredictionPersonalEvent {
  prediction: PredictionRecordDTO;
  newTotalPoints: number;
  currentStreak: number;
}

export interface LeaderboardUpdateEvent {
  matchId: string;
  top: LeaderboardEntryDTO[];
}

export interface ChatRejectedEvent {
  clientMsgId: string;
  reason: string;
  mutedUntil?: string | null;
}

export interface ChatDeletedEvent {
  messageId: string;
}

export interface PresenceCountEvent {
  matchId: string;
  viewerCount: number;
}

export type ServerToClientChatMessage = ChatMessageDTO;

