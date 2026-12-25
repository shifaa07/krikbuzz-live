import type { Server as HttpServer, IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import {
  calcRunRate,
  formatOvers,
  type BallEventDTO,
} from '@krikbuzz/shared';
import { allowedOrigins } from '../config/env.js';
import { logger } from '../config/logger.js';
import { BallModel, CommentaryModel, InningsModel, MatchModel } from '../models/index.js';
import { buildBallBadge } from '../modules/cricket/engine.js';
import { loadHydratedMatch } from '../modules/matches/matches.service.js';
import { onRealtimeEvent, type PublishedBallMessage, type RealtimeWsEvent } from './pubsub.js';

export interface ReplayProvider {
  getBallsAfter(matchId: string, sinceSeq: number): Promise<PublishedBallMessage[]>;
}

interface ClientSession {
  ws: WebSocket;
  matchId: string;
  mode: 'replaying' | 'live';
  lastSentSeq: number;
  buffer: PublishedBallMessage[];
  isAlive: boolean;
}

export const defaultMongoReplayProvider: ReplayProvider = {
  async getBallsAfter(matchId: string, sinceSeq: number): Promise<PublishedBallMessage[]> {
    const h = await loadHydratedMatch(matchId);
    const allPlayers = [...h.teamAPlayers, ...h.teamBPlayers];
    const playerById = new Map(allPlayers.map((p) => [p._id, p]));

    const inningsRows = await InningsModel.find({
      matchId: h.match._id,
      cycleNumber: h.match.cycleNumber,
    }).lean();
    const innById = new Map(inningsRows.map((i) => [i._id, i]));

    const ballDocs = await BallModel.find({
      matchId: h.match._id,
      cycleNumber: h.match.cycleNumber,
      seq: { $gt: sinceSeq },
    })
      .sort({ seq: 1 })
      .lean();

    if (ballDocs.length === 0) return [];

    const comms = await CommentaryModel.find({
      ballId: { $in: ballDocs.map((b) => b._id) },
    }).lean();
    const commByBallId = new Map(comms.map((c) => [c.ballId, c]));

    return ballDocs.map((b) => {
      const inn = innById.get(b.inningsId);
      const badge = buildBallBadge(b);
      const comm = commByBallId.get(b._id);
      const legalBallsAtBall = b.overNumber * 6 + b.ballInOver;

      const ballDTO: BallEventDTO = {
        id: b._id,
        matchId: b.matchId,
        cycleNumber: b.cycleNumber,
        inningsId: b.inningsId,
        inningsNumber: inn?.inningsNumber ?? 1,
        seq: b.seq,
        overNumber: b.overNumber,
        ballInOver: b.ballInOver,
        overLabel: `${b.overNumber}.${b.ballInOver}`,
        isLegal: b.isLegal,
        batterId: b.batterId,
        batterName: playerById.get(b.batterId)?.fullName ?? 'Batter',
        nonStrikerId: b.nonStrikerId,
        bowlerId: b.bowlerId,
        bowlerName: playerById.get(b.bowlerId)?.fullName ?? 'Bowler',
        runsOffBat: b.runsOffBat,
        extraType: b.extraType,
        extraRuns: b.extraRuns,
        totalRuns: b.totalRuns,
        isFour: b.isFour,
        isSix: b.isSix,
        isWicket: b.isWicket,
        wicketType: b.wicketType,
        dismissedPlayerId: b.dismissedPlayerId,
        dismissedPlayerName: b.dismissedPlayerId
          ? (playerById.get(b.dismissedPlayerId)?.fullName ?? 'Batter')
          : null,
        scoreAfter: b.scoreAfter,
        wicketsAfter: b.wicketsAfter,
        badgeLabel: badge.badgeLabel,
        badgeKind: badge.badgeKind,
        commentary: comm ? { text: comm.text, source: comm.source } : null,
        createdAt: new Date(b.createdAt).toISOString(),
      };

      return {
        type: 'ball',
        matchId: b.matchId,
        cycleNumber: b.cycleNumber,
        seq: b.seq,
        replayed: true,
        ball: ballDTO,
        score: {
          runs: b.scoreAfter,
          wickets: b.wicketsAfter,
          overs: formatOvers(legalBallsAtBall),
          runRate: calcRunRate(b.scoreAfter, legalBallsAtBall),
          inningsNumber: inn?.inningsNumber ?? 1,
          target: inn?.target ?? null,
        },
        timestamp: new Date(b.createdAt).toISOString(),
      };
    });
  },
};

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

/**
 * Attaches the raw WebSocket endpoint at `/ws?matchId=demo&since=<seq>`.
 * Coexists cleanly with Socket.IO (`/socket.io`) on the same HTTP server.
 *
 * Replay-to-live guarantee (zero skips, zero duplicates):
 * 1. Client joins in `replaying` mode with `lastSentSeq = since`.
 * 2. Concurrent live deliveries arriving during DB replay are buffered.
 * 3. Missed balls are sent in strict ascending `seq` order, advancing `lastSentSeq`.
 * 4. Buffered live balls are sorted & flushed, skipping any `seq <= lastSentSeq`.
 * 5. Client switches atomically to `live` mode.
 */
export function attachRawWebSocketServer(
  httpServer: HttpServer,
  replayProvider: ReplayProvider = defaultMongoReplayProvider
): { wss: WebSocketServer; broadcast: (msg: PublishedBallMessage) => void; close: () => void } {
  const wss = new WebSocketServer({ noServer: true });
  const sessionsByMatch = new Map<string, Set<ClientSession>>();

  const addSession = (session: ClientSession) => {
    let set = sessionsByMatch.get(session.matchId);
    if (!set) {
      set = new Set();
      sessionsByMatch.set(session.matchId, set);
    }
    set.add(session);
  };

  const removeSession = (session: ClientSession) => {
    const set = sessionsByMatch.get(session.matchId);
    if (!set) return;
    set.delete(session);
    if (set.size === 0) {
      sessionsByMatch.delete(session.matchId);
    }
  };

  const deliverToSession = (session: ClientSession, msg: PublishedBallMessage) => {
    if (session.ws.readyState !== WebSocket.OPEN) return;
    if (session.mode === 'replaying') {
      session.buffer.push(msg);
      return;
    }
    if (msg.seq <= session.lastSentSeq) return;
    session.lastSentSeq = msg.seq;
    sendJson(session.ws, msg);
  };

  const broadcast = (msg: RealtimeWsEvent) => {
    const set = sessionsByMatch.get(msg.matchId);
    if (!set) return;
    for (const session of set) {
      if (msg.type === 'ball') {
        deliverToSession(session, msg);
      } else {
        sendJson(session.ws, msg);
      }
    }
  };

  const unsubscribe = onRealtimeEvent(broadcast);

  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      return; // Leave /socket.io and any other upgrade paths untouched
    }

    // CSWSH protection: if browser sends Origin header, enforce allowlist (also allow same-host dev proxy)
    const origin = req.headers.origin;
    if (origin) {
      const hostOrigin = `http://${req.headers.host || ''}`;
      const tlsHostOrigin = `https://${req.headers.host || ''}`;
      const allowed =
        allowedOrigins.includes(origin) || origin === hostOrigin || origin === tlsHostOrigin;
      if (!allowed) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  };

  httpServer.on('upgrade', onUpgrade);

  wss.on('connection', async (ws: WebSocket, req: IncomingMessage) => {
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const matchId = (url.searchParams.get('matchId') || 'demo').trim();
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(matchId)) {
      sendJson(ws, { type: 'error', code: 'INVALID_MATCH_ID', message: 'Invalid matchId format' });
      ws.close(1008, 'Invalid matchId');
      return;
    }
    const rawSince = url.searchParams.get('since');
    const parsedSince = rawSince !== null ? Number(rawSince) : 0;
    const sinceSeq = Number.isFinite(parsedSince) && parsedSince >= 0 ? Math.floor(parsedSince) : 0;

    // Verify match exists quickly when using default MongoDB provider
    if (replayProvider === defaultMongoReplayProvider) {
      try {
        const exists = await MatchModel.exists({ _id: matchId });
        if (!exists) {
          sendJson(ws, { type: 'error', code: 'MATCH_NOT_FOUND', message: `Match "${matchId}" not found` });
          ws.close(1008, 'Match not found');
          return;
        }
      } catch (err) {
        sendJson(ws, { type: 'error', code: 'DB_UNAVAILABLE', message: 'Database temporarily unavailable' });
        ws.close(1011, 'Database unavailable');
        logger.debug({ err }, 'WS match lookup failed');
        return;
      }
    }

    const session: ClientSession = {
      ws,
      matchId,
      mode: 'replaying',
      lastSentSeq: sinceSeq,
      buffer: [],
      isAlive: true,
    };

    addSession(session);

    ws.on('pong', () => {
      session.isAlive = true;
    });

    ws.on('close', () => {
      removeSession(session);
    });

    ws.on('error', () => {
      removeSession(session);
    });

    try {
      const missed = await replayProvider.getBallsAfter(matchId, sinceSeq);
      missed.sort((a, b) => a.seq - b.seq);

      for (const msg of missed) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (msg.seq <= session.lastSentSeq) continue;
        session.lastSentSeq = msg.seq;
        sendJson(ws, { ...msg, replayed: true });
      }

      // Flush buffered live events that arrived during replay without skips or duplicates
      const pending = session.buffer.splice(0, session.buffer.length).sort((a, b) => a.seq - b.seq);
      for (const msg of pending) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (msg.seq <= session.lastSentSeq) continue;
        session.lastSentSeq = msg.seq;
        sendJson(ws, { ...msg, replayed: false });
      }

      session.mode = 'live';
    } catch (err) {
      logger.warn({ err, matchId, sinceSeq }, 'WS missed-ball replay failed');
      // Still transition to live so future balls flow once DB recovers
      session.mode = 'live';
    }
  });

  // Periodic heartbeat keeps connections clean and frees stale sockets
  const heartbeat = setInterval(() => {
    for (const set of sessionsByMatch.values()) {
      for (const session of set) {
        if (!session.isAlive) {
          removeSession(session);
          session.ws.terminate();
          continue;
        }
        session.isAlive = false;
        session.ws.ping();
      }
    }
  }, 25000);
  heartbeat.unref?.();

  const close = () => {
    clearInterval(heartbeat);
    unsubscribe();
    httpServer.off('upgrade', onUpgrade);
    for (const set of sessionsByMatch.values()) {
      for (const session of set) {
        session.ws.close(1001, 'Server shutting down');
      }
    }
    sessionsByMatch.clear();
    wss.close();
  };

  return { wss, broadcast, close };
}

