import { useMatchStore, type RawWsBallPayload } from '@/store/match.store';
import type { AiSource, ChatMessageDTO, LeaderboardEntryDTO } from '@krikbuzz/shared';

export interface PredictionLockedEvent {
  type: 'prediction_locked';
  matchId: string;
  cycleNumber: number;
  inningsNumber: number;
  overNumber: number;
  lockedCount: number;
  timestamp: string;
}

export interface PredictionSettledEvent {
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

export interface PointsAwardedEvent {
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

export type AnyLiveWsEvent =
  | RawWsBallPayload
  | PredictionLockedEvent
  | PredictionSettledEvent
  | PointsAwardedEvent
  | LeaderboardUpdateWsEvent
  | ChatMessageWsEvent
  | ChatDeletedWsEvent
  | BallCommentaryWsEvent;

function buildWsUrl(matchId: string, since: number): string {
  const configured =
    (import.meta.env.VITE_WS_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  if (configured) {
    const wsBase = configured
      .replace(/\/+$/, '')
      .replace(/^http:\/\//i, 'ws://')
      .replace(/^https:\/\//i, 'wss://');
    return `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}

export interface LiveWsHandle {
  close: () => void;
}

export function connectRawMatchWs(
  matchId: string,
  options: {
    onBallApplied?: (msg: RawWsBallPayload) => void;
    onEvent?: (evt: AnyLiveWsEvent) => void;
    onOpen?: () => void;
    initialSince?: number;
  } = {}
): LiveWsHandle {
  let ws: WebSocket | null = null;
  let closedByCaller = false;
  let retryAttempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const scheduleReconnect = () => {
    if (closedByCaller) return;
    retryAttempt += 1;
    const delay = Math.min(8000, 750 * Math.pow(1.6, retryAttempt - 1));
    useMatchStore.getState().setConnectionState('reconnecting');
    retryTimer = setTimeout(() => {
      open();
    }, delay);
  };

  const open = () => {
    if (closedByCaller) return;
    const store = useMatchStore.getState();
    const since = Math.max(options.initialSince ?? 0, store.lastSeq);
    store.setConnectionState(retryAttempt > 0 ? 'reconnecting' : 'connecting');

    try {
      ws = new WebSocket(buildWsUrl(matchId, since));
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      const isReconnect = retryAttempt > 0;
      retryAttempt = 0;
      useMatchStore.getState().setConnectionState('live');
      if (isReconnect) {
        options.onOpen?.();
      }
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(String(event.data)) as AnyLiveWsEvent | { type: string };
        const st = useMatchStore.getState();

        if (data.type === 'ball') {
          const msg = data as RawWsBallPayload;
          const applied = st.applyRawWsBall(msg);
          if (applied) {
            options.onBallApplied?.(msg);
            options.onEvent?.(msg);
          }
          return;
        }

        if (data.type === 'ball_commentary') {
          const evt = data as BallCommentaryWsEvent;
          st.applyCommentaryUpdate(evt.ballId, evt.seq, evt.text, evt.source);
          options.onEvent?.(evt);
          return;
        }

        if (data.type === 'chat_message') {
          const evt = data as ChatMessageWsEvent;
          st.appendChatMessage(evt.message);
          options.onEvent?.(evt);
          return;
        }

        if (data.type === 'chat_deleted') {
          const evt = data as ChatDeletedWsEvent;
          st.removeChatMessage(evt.messageId);
          options.onEvent?.(evt);
          return;
        }

        if (data.type === 'leaderboard_update') {
          const evt = data as LeaderboardUpdateWsEvent;
          st.setLeaderboard(evt.top);
          options.onEvent?.(evt);
          return;
        }

        if (
          data.type === 'prediction_locked' ||
          data.type === 'prediction_settled' ||
          data.type === 'points_awarded'
        ) {
          options.onEvent?.(data as AnyLiveWsEvent);
        }
      } catch {
        // Ignore malformed frames
      }
    };

    ws.onerror = () => {
      if (!closedByCaller) {
        useMatchStore.getState().setConnectionState('offline');
      }
    };

    ws.onclose = (event) => {
      ws = null;
      // Do not loop-reconnect when the server rejects matchId (policy violation 1008)
      if (!closedByCaller && event.code !== 1008) {
        scheduleReconnect();
      } else if (!closedByCaller && event.code === 1008) {
        useMatchStore.getState().setConnectionState('offline');
      }
    };
  };

  open();

  return {
    close: () => {
      closedByCaller = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (ws) {
        ws.close(1000, 'Leaving view');
        ws = null;
      }
    },
  };
}
