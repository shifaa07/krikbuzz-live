import type { AiSource, BallEventDTO, ChatMessageDTO, LeaderboardEntryDTO } from '@krikbuzz/shared';
import { logger } from '../config/logger.js';
import { isRedisAvailable, redisPub, redisSub } from '../config/redis.js';

export const BALL_EVENT_CHANNEL = 'kb:events:ball';

export interface PublishedBallMessage {
  type: 'ball';
  matchId: string;
  cycleNumber: number;
  seq: number;
  replayed: boolean;
  ball: BallEventDTO;
  score: {
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
    inningsNumber: number;
    target: number | null;
  };
  timestamp: string;
}

export interface PredictionLockedWsEvent {
  type: 'prediction_locked';
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  overNumber: number;
  lockedCount: number;
  timestamp: string;
}

export interface PredictionSettledWsEvent {
  type: 'prediction_settled';
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  overNumber: number;
  runsInOver: number;
  actualBucket: string;
  settledCount: number;
  timestamp: string;
}

export interface PointsAwardedWsEvent {
  type: 'points_awarded';
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  overNumber: number;
  awards: Array<{
    userId: string;
    predictionId: string;
    choice: string;
    actualBucket: string;
    outcome: string | null;
    pointsAwarded: number;
    newTotalPoints: number;
  }>;
  timestamp: string;
}

export interface LeaderboardUpdateWsEvent {
  type: 'leaderboard_update';
  matchId: string;
  top: LeaderboardEntryDTO[];
  timestamp: string;
}

export interface ChatMessageWsEvent {
  type: 'chat_message';
  matchId: string;
  message: ChatMessageDTO;
  timestamp: string;
}

export interface ChatDeletedWsEvent {
  type: 'chat_deleted';
  matchId: string;
  messageId: string;
  timestamp: string;
}

export interface BallCommentaryWsEvent {
  type: 'ball_commentary';
  matchId: string;
  cycleNumber: number;
  ballId: string;
  seq: number;
  text: string;
  source: AiSource;
  timestamp: string;
}

export type RealtimeWsEvent =
  | PublishedBallMessage
  | PredictionLockedWsEvent
  | PredictionSettledWsEvent
  | PointsAwardedWsEvent
  | LeaderboardUpdateWsEvent
  | ChatMessageWsEvent
  | ChatDeletedWsEvent
  | BallCommentaryWsEvent;

type BallListener = (msg: PublishedBallMessage) => void;
type GenericListener = (msg: RealtimeWsEvent) => void;

const ballListeners = new Set<BallListener>();
const eventListeners = new Set<GenericListener>();
let subscribed = false;

export function onBallEvent(listener: BallListener): () => void {
  ballListeners.add(listener);
  return () => {
    ballListeners.delete(listener);
  };
}

export function onRealtimeEvent(listener: GenericListener): () => void {
  eventListeners.add(listener);
  return () => {
    eventListeners.delete(listener);
  };
}

function fanOutLocal(msg: RealtimeWsEvent): void {
  if (msg.type === 'ball') {
    for (const listener of ballListeners) {
      try {
        listener(msg);
      } catch (err) {
        logger.debug({ err }, 'Ball event listener error');
      }
    }
  }
  for (const listener of eventListeners) {
    try {
      listener(msg);
    } catch (err) {
      logger.debug({ err }, 'Realtime event listener error');
    }
  }
}

export async function initBallPubSub(): Promise<void> {
  if (!isRedisAvailable() || subscribed) {
    return;
  }
  try {
    await redisSub.subscribe(BALL_EVENT_CHANNEL);
    redisSub.on('message', (channel, raw) => {
      if (channel !== BALL_EVENT_CHANNEL) return;
      try {
        const msg = JSON.parse(raw) as RealtimeWsEvent;
        fanOutLocal(msg);
      } catch (err) {
        logger.debug({ err }, 'Invalid Redis Pub/Sub payload');
      }
    });
    subscribed = true;
    logger.info({ channel: BALL_EVENT_CHANNEL }, 'Redis Pub/Sub broadcaster active');
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'Redis Pub/Sub subscribe failed — falling back to single-instance broadcast'
    );
  }
}

export async function publishRealtimeEvent(msg: RealtimeWsEvent): Promise<void> {
  if (isRedisAvailable() && subscribed) {
    try {
      await redisPub.publish(BALL_EVENT_CHANNEL, JSON.stringify(msg));
      return;
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Redis publish failed — delivering locally'
      );
    }
  }
  fanOutLocal(msg);
}

export async function publishBallEvent(msg: PublishedBallMessage): Promise<void> {
  return publishRealtimeEvent(msg);
}
