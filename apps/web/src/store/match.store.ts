import { create } from 'zustand';
import type {
  BallEventDTO,
  ChatMessageDTO,
  LeaderboardEntryDTO,
  MatchSnapshotDTO,
  PredictionRecordDTO,
} from '@krikbuzz/shared';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface RawWsBallPayload {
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

interface MatchState {
  snapshot: MatchSnapshotDTO | null;
  commentary: BallEventDTO[];
  chatMessages: ChatMessageDTO[];
  leaderboard: LeaderboardEntryDTO[];
  myPredictions: PredictionRecordDTO[];
  lastCycleNumber: number;
  lastSeq: number;
  connectionState: ConnectionState;
  lastFlashEvent: { kind: 'four' | 'six' | 'wicket'; seq: number } | null;
  toastBanner: { id: number; text: string; tone: 'info' | 'success' | 'error' } | null;

  setSnapshot: (snapshot: MatchSnapshotDTO) => void;
  applyNewBall: (ball: BallEventDTO, snapshot: MatchSnapshotDTO) => void;
  applyRawWsBall: (msg: RawWsBallPayload) => boolean;
  applyReplayBatch: (cycleNumber: number, balls: BallEventDTO[]) => void;
  applyCommentaryUpdate: (ballId: string, seq: number, text: string, source: 'GEMINI' | 'FALLBACK') => void;
  setCommentaryFeed: (items: BallEventDTO[]) => void;
  setChatMessages: (items: ChatMessageDTO[]) => void;
  appendChatMessage: (msg: ChatMessageDTO) => void;
  removeChatMessage: (messageId: string) => void;
  setLeaderboard: (items: LeaderboardEntryDTO[]) => void;
  setViewerCount: (count: number) => void;
  setMyPredictions: (items: PredictionRecordDTO[]) => void;
  upsertMyPrediction: (pred: PredictionRecordDTO) => void;
  setConnectionState: (state: ConnectionState) => void;
  showToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
  clearToast: () => void;
}

export const useMatchStore = create<MatchState>((set, get) => ({
  snapshot: null,
  commentary: [],
  chatMessages: [],
  leaderboard: [],
  myPredictions: [],
  lastCycleNumber: 1,
  lastSeq: 0,
  connectionState: 'connecting',
  lastFlashEvent: null,
  toastBanner: null,

  setSnapshot: (snapshot) => {
    const state = get();
    const prevCycle = state.lastCycleNumber;
    const isNewCycle = snapshot.match.cycleNumber !== prevCycle;
    const baseCommentary = isNewCycle ? [] : state.commentary;

    // Merge snapshot.recentBalls so HTTP polling fallback keeps the Ball-by-Ball
    // feed up to date even when persistent WebSockets are unavailable.
    const byKey = new Map<string, BallEventDTO>();
    for (const b of baseCommentary) {
      byKey.set(`${b.cycleNumber}:${b.seq}`, b);
    }
    for (const b of snapshot.recentBalls) {
      const key = `${b.cycleNumber}:${b.seq}`;
      const existing = byKey.get(key);
      byKey.set(key, existing ? { ...existing, ...b, commentary: b.commentary ?? existing.commentary } : b);
    }
    const mergedCommentary = Array.from(byKey.values())
      .sort((a, b) => b.seq - a.seq)
      .slice(0, 60);

    set({
      snapshot,
      commentary: mergedCommentary,
      lastCycleNumber: snapshot.match.cycleNumber,
      lastSeq: Math.max(isNewCycle ? 0 : state.lastSeq, snapshot.match.lastSeq),
      ...(isNewCycle ? { lastFlashEvent: null } : {}),
    });
  },

  applyNewBall: (ball, snapshot) => {
    const existing = get().commentary;
    const deduped = existing.some((b) => b.id === ball.id)
      ? existing.map((b) => (b.id === ball.id ? { ...b, ...ball, commentary: ball.commentary ?? b.commentary } : b))
      : [ball, ...existing].slice(0, 60);

    const flash = ball.isWicket
      ? { kind: 'wicket' as const, seq: ball.seq }
      : ball.isSix
        ? { kind: 'six' as const, seq: ball.seq }
        : ball.isFour
          ? { kind: 'four' as const, seq: ball.seq }
          : null;

    set({
      snapshot,
      commentary: deduped,
      lastCycleNumber: ball.cycleNumber,
      lastSeq: Math.max(get().lastSeq, ball.seq),
      ...(flash ? { lastFlashEvent: flash } : {}),
    });
  },

  applyRawWsBall: (msg) => {
    const state = get();
    // Reset local ball ledger cleanly when match rolls over to a new cycle
    const isNewCycle = msg.cycleNumber > state.lastCycleNumber;
    if (!isNewCycle && msg.cycleNumber === state.lastCycleNumber && msg.seq <= state.lastSeq) {
      // Duplicate or older delivery — ignore cleanly
      if (state.commentary.some((b) => b.id === msg.ball.id || (b.cycleNumber === msg.cycleNumber && b.seq === msg.seq))) {
        return false;
      }
    }

    const baseCommentary = isNewCycle ? [] : state.commentary;
    const withoutDup = baseCommentary.filter(
      (b) => b.id !== msg.ball.id && !(b.cycleNumber === msg.cycleNumber && b.seq === msg.seq)
    );
    const nextCommentary = [msg.ball, ...withoutDup]
      .sort((a, b) => b.seq - a.seq)
      .slice(0, 60);

    const nextSeq = isNewCycle ? msg.seq : Math.max(state.lastSeq, msg.seq);

    let nextSnapshot = state.snapshot;
    if (state.snapshot) {
      const prevRecent = isNewCycle ? [] : state.snapshot.recentBalls;
      const recentDeduped = prevRecent.filter(
        (b) => b.id !== msg.ball.id && !(b.cycleNumber === msg.cycleNumber && b.seq === msg.seq)
      );
      const nextRecent = [...recentDeduped, msg.ball]
        .sort((a, b) => a.seq - b.seq)
        .slice(-12);

      const nextInnings = state.snapshot.innings.map((inn) => {
        if (inn.inningsNumber !== msg.score.inningsNumber) return inn;
        const [ovStr, ballStr] = msg.score.overs.split('.');
        const legalBalls = (Number(ovStr) || 0) * 6 + (Number(ballStr) || 0);
        return {
          ...inn,
          runs: msg.score.runs,
          wickets: msg.score.wickets,
          legalBalls,
          oversFormatted: msg.score.overs,
          runRate: msg.score.runRate,
        };
      });

      nextSnapshot = {
        ...state.snapshot,
        match: {
          ...state.snapshot.match,
          cycleNumber: msg.cycleNumber,
          currentInningsNumber: msg.score.inningsNumber,
          lastSeq: nextSeq,
        },
        innings: nextInnings,
        recentBalls: nextRecent,
      };
    }

    const flash =
      !msg.replayed && msg.ball.isWicket
        ? { kind: 'wicket' as const, seq: msg.seq }
        : !msg.replayed && msg.ball.isSix
          ? { kind: 'six' as const, seq: msg.seq }
          : !msg.replayed && msg.ball.isFour
            ? { kind: 'four' as const, seq: msg.seq }
            : null;

    set({
      snapshot: nextSnapshot,
      commentary: nextCommentary,
      lastCycleNumber: msg.cycleNumber,
      lastSeq: nextSeq,
      ...(flash ? { lastFlashEvent: flash } : {}),
    });
    return true;
  },

  applyReplayBatch: (cycleNumber, balls) => {
    if (balls.length === 0) return;
    const existing = get().commentary;
    const byId = new Map(existing.map((b) => [b.id, b]));
    let maxSeq = get().lastSeq;
    for (const ball of balls) {
      byId.set(ball.id, ball);
      if (ball.seq > maxSeq) maxSeq = ball.seq;
    }
    const merged = Array.from(byId.values())
      .filter((b) => b.cycleNumber === cycleNumber)
      .sort((a, b) => b.seq - a.seq)
      .slice(0, 60);

    set({
      commentary: merged,
      lastCycleNumber: cycleNumber,
      lastSeq: maxSeq,
    });
  },

  applyCommentaryUpdate: (ballId, _seq, text, source) => {
    set((state) => ({
      commentary: state.commentary.map((b) =>
        b.id === ballId ? { ...b, commentary: { text, source } } : b
      ),
      snapshot: state.snapshot
        ? {
            ...state.snapshot,
            recentBalls: state.snapshot.recentBalls.map((b) =>
              b.id === ballId ? { ...b, commentary: { text, source } } : b
            ),
          }
        : null,
    }));
  },

  setCommentaryFeed: (items) => set({ commentary: items }),

  setChatMessages: (items) => set({ chatMessages: items }),

  appendChatMessage: (msg) =>
    set((state) => {
      if (state.chatMessages.some((m) => m.id === msg.id)) return state;
      return { chatMessages: [...state.chatMessages, msg].slice(-120) };
    }),

  removeChatMessage: (messageId) =>
    set((state) => ({
      chatMessages: state.chatMessages.filter((m) => m.id !== messageId),
    })),

  setLeaderboard: (items) => set({ leaderboard: items }),

  setViewerCount: (viewerCount) =>
    set((state) =>
      state.snapshot ? { snapshot: { ...state.snapshot, viewerCount } } : state
    ),

  setMyPredictions: (items) => set({ myPredictions: items }),

  upsertMyPrediction: (pred) =>
    set((state) => {
      const idx = state.myPredictions.findIndex((p) => p.id === pred.id);
      if (idx === -1) {
        return { myPredictions: [pred, ...state.myPredictions].slice(0, 40) };
      }
      const next = [...state.myPredictions];
      next[idx] = pred;
      return { myPredictions: next };
    }),

  setConnectionState: (connectionState) => set({ connectionState }),

  showToast: (text, tone = 'info') =>
    set({ toastBanner: { id: Date.now(), text, tone } }),

  clearToast: () => set({ toastBanner: null }),
}));

