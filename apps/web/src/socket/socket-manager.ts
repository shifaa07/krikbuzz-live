import { io, type Socket } from 'socket.io-client';
import {
  SOCKET_EVENTS,
  type BallCommentaryEvent,
  type BallNewEvent,
  type ChatDeletedEvent,
  type ChatMessageDTO,
  type ChatRejectedEvent,
  type LeaderboardUpdateEvent,
  type MatchReplayBatchEvent,
  type MatchSnapshotDTO,
  type MatchStatusEvent,
  type PredictionPersonalEvent,
  type PredictionSettledEvent,
  type PresenceCountEvent,
} from '@krikbuzz/shared';
import { useAuthStore } from '@/store/auth.store';
import { useMatchStore } from '@/store/match.store';

const WS_BASE =
  (import.meta.env.VITE_WS_URL as string | undefined)?.trim().replace(/\/+$/, '') ||
  (import.meta.env.VITE_API_URL as string | undefined)?.trim().replace(/\/+$/, '') ||
  undefined;

let socket: Socket | null = null;
let currentMatchId: string | null = null;

export function connectMatchSocket(matchId: string): Socket {
  const token = useAuthStore.getState().accessToken;
  currentMatchId = matchId;

  if (socket) {
    socket.disconnect();
    socket = null;
  }

  const store = useMatchStore.getState();
  store.setConnectionState('connecting');

  socket = io(WS_BASE, {
    auth: token ? { token } : undefined,
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 6000,
  });

  socket.on('connect', () => {
    const st = useMatchStore.getState();
    st.setConnectionState('live');
    socket?.emit(SOCKET_EVENTS.MATCH_JOIN, {
      matchId,
      lastCycleNumber: st.lastSeq > 0 ? st.lastCycleNumber : undefined,
      lastSeq: st.lastSeq > 0 ? st.lastSeq : undefined,
    });
  });

  socket.on('disconnect', () => {
    useMatchStore.getState().setConnectionState('reconnecting');
  });

  socket.on('connect_error', () => {
    useMatchStore.getState().setConnectionState('offline');
  });

  socket.on(SOCKET_EVENTS.MATCH_SNAPSHOT, (snapshot: MatchSnapshotDTO) => {
    useMatchStore.getState().setSnapshot(snapshot);
  });

  socket.on(SOCKET_EVENTS.MATCH_REPLAY_BATCH, (batch: MatchReplayBatchEvent) => {
    if (batch.matchId !== currentMatchId) return;
    useMatchStore.getState().applyReplayBatch(batch.cycleNumber, batch.balls);
  });

  socket.on(SOCKET_EVENTS.BALL_NEW, (evt: BallNewEvent) => {
    if (evt.matchId !== currentMatchId) return;
    const st = useMatchStore.getState();
    // Detect sequence gap & request immediate replay
    if (
      evt.cycleNumber === st.lastCycleNumber &&
      st.lastSeq > 0 &&
      evt.seq > st.lastSeq + 1
    ) {
      socket?.emit(SOCKET_EVENTS.MATCH_REPLAY, {
        matchId: evt.matchId,
        cycleNumber: evt.cycleNumber,
        fromSeq: st.lastSeq,
      });
    }
    st.applyNewBall(evt.ball, evt.snapshot);
  });

  socket.on(SOCKET_EVENTS.BALL_COMMENTARY, (evt: BallCommentaryEvent) => {
    if (evt.matchId !== currentMatchId) return;
    useMatchStore.getState().applyCommentaryUpdate(evt.ballId, evt.seq, evt.text, evt.source);
  });

  socket.on(SOCKET_EVENTS.MATCH_STATUS, (evt: MatchStatusEvent) => {
    if (evt.matchId !== currentMatchId) return;
    const cur = useMatchStore.getState().snapshot;
    if (cur) {
      useMatchStore.getState().setSnapshot({
        ...cur,
        match: {
          ...cur.match,
          status: evt.status,
          simEnabled: evt.simEnabled,
          simIntervalMs: evt.simIntervalMs,
          resultText: evt.resultText,
        },
      });
    }
  });

  socket.on(SOCKET_EVENTS.PREDICTION_SETTLED, (evt: PredictionSettledEvent) => {
    if (evt.matchId !== currentMatchId) return;
    useMatchStore
      .getState()
      .showToast(
        `Over ${evt.overNumber + 1} complete: ${evt.runsInOver} runs, ${evt.wicketsInOver} wkt${evt.wicketsInOver === 1 ? '' : 's'} — predictions settled!`,
        'info'
      );
  });

  socket.on(SOCKET_EVENTS.PREDICTION_PERSONAL, (evt: PredictionPersonalEvent) => {
    const st = useMatchStore.getState();
    st.upsertMyPrediction(evt.prediction);
    if (evt.prediction.status === 'WON') {
      st.showToast(
        `Prediction WON! +${evt.prediction.pointsAwarded} pts (Total: ${evt.newTotalPoints})`,
        'success'
      );
    }
  });

  socket.on(SOCKET_EVENTS.LEADERBOARD_UPDATE, (evt: LeaderboardUpdateEvent) => {
    if (evt.matchId !== currentMatchId) return;
    useMatchStore.getState().setLeaderboard(evt.top);
  });

  socket.on(SOCKET_EVENTS.CHAT_MESSAGE, (msg: ChatMessageDTO) => {
    if (msg.matchId !== currentMatchId) return;
    useMatchStore.getState().appendChatMessage(msg);
  });

  socket.on(SOCKET_EVENTS.CHAT_DELETED, (evt: ChatDeletedEvent) => {
    useMatchStore.getState().removeChatMessage(evt.messageId);
  });

  socket.on(SOCKET_EVENTS.CHAT_REJECTED, (evt: ChatRejectedEvent) => {
    useMatchStore.getState().showToast(evt.reason, 'error');
  });

  socket.on(SOCKET_EVENTS.PRESENCE_COUNT, (evt: PresenceCountEvent) => {
    if (evt.matchId !== currentMatchId) return;
    useMatchStore.getState().setViewerCount(evt.viewerCount);
  });

  return socket;
}

export function disconnectMatchSocket(): void {
  if (socket) {
    if (currentMatchId) {
      socket.emit(SOCKET_EVENTS.MATCH_LEAVE, { matchId: currentMatchId });
    }
    socket.disconnect();
    socket = null;
    currentMatchId = null;
  }
}

export function sendSocketChatMessage(matchId: string, body: string): boolean {
  if (!socket || !socket.connected) return false;
  const clientMsgId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  socket.emit(SOCKET_EVENTS.CHAT_SEND, { matchId, clientMsgId, body });
  return true;
}

