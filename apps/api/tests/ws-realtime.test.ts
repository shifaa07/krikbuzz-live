import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { attachRawWebSocketServer, type ReplayProvider } from '../src/realtime/ws.js';
import { publishBallEvent, publishRealtimeEvent, type PublishedBallMessage } from '../src/realtime/pubsub.js';

function makeBallMessage(seq: number, replayed = false): PublishedBallMessage {
  return {
    type: 'ball',
    matchId: 'demo',
    cycleNumber: 1,
    seq,
    replayed,
    ball: {
      id: `ball-${seq}`,
      matchId: 'demo',
      cycleNumber: 1,
      inningsId: 'inn-1',
      inningsNumber: 1,
      seq,
      overNumber: Math.floor((seq - 1) / 6),
      ballInOver: ((seq - 1) % 6) + 1,
      overLabel: `${Math.floor((seq - 1) / 6)}.${((seq - 1) % 6) + 1}`,
      isLegal: true,
      batterId: 'p1',
      batterName: 'Rohit Sharma',
      nonStrikerId: 'p2',
      bowlerId: 'b1',
      bowlerName: 'Mitchell Starc',
      runsOffBat: seq % 2 === 0 ? 4 : 1,
      extraType: 'NONE',
      extraRuns: 0,
      totalRuns: seq % 2 === 0 ? 4 : 1,
      isFour: seq % 2 === 0,
      isSix: false,
      isWicket: false,
      wicketType: null,
      dismissedPlayerId: null,
      dismissedPlayerName: null,
      scoreAfter: seq * 2,
      wicketsAfter: 0,
      badgeLabel: seq % 2 === 0 ? '4' : '1',
      badgeKind: seq % 2 === 0 ? 'four' : 'run',
      commentary: null,
      createdAt: new Date().toISOString(),
    },
    score: {
      runs: seq * 2,
      wickets: 0,
      overs: `${Math.floor(seq / 6)}.${seq % 6}`,
      runRate: 12,
      inningsNumber: 1,
      target: null,
    },
    timestamp: new Date().toISOString(),
  };
}

function collectMessages(ws: WebSocket, count: number, timeoutMs = 4000): Promise<PublishedBallMessage[]> {
  return new Promise((resolve, reject) => {
    const out: PublishedBallMessage[] = [];
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${count} messages (got ${out.length})`)), timeoutMs);
    ws.on('message', (data) => {
      out.push(JSON.parse(data.toString()) as PublishedBallMessage);
      if (out.length >= count) {
        clearTimeout(timer);
        resolve(out);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe('Raw WebSocket /ws endpoint & replay-to-live transition', () => {
  let server: http.Server | null = null;
  let closeWs: (() => void) | null = null;

  afterEach(async () => {
    closeWs?.();
    closeWs = null;
    if (server) {
      await new Promise<void>((res) => server!.close(() => res()));
      server = null;
    }
  });

  async function startTestServer(provider: ReplayProvider): Promise<number> {
    server = http.createServer();
    const attached = attachRawWebSocketServer(server, provider);
    closeWs = attached.close;
    await new Promise<void>((res) => server!.listen(0, '127.0.0.1', () => res()));
    const addr = server.address();
    return typeof addr === 'object' && addr ? addr.port : 0;
  }

  it('broadcasts live type="ball" messages to multiple simultaneous clients', async () => {
    const port = await startTestServer({
      getBallsAfter: async () => [],
    });

    const c1 = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    const c2 = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);

    await Promise.all([
      new Promise((res) => c1.once('open', res)),
      new Promise((res) => c2.once('open', res)),
    ]);

    // Give async replay handler a tick to enter live mode
    await new Promise((r) => setTimeout(r, 40));

    const p1 = collectMessages(c1, 3);
    const p2 = collectMessages(c2, 3);

    await publishBallEvent(makeBallMessage(1));
    await publishBallEvent(makeBallMessage(2));
    await publishBallEvent(makeBallMessage(3));

    const [m1, m2] = await Promise.all([p1, p2]);
    expect(m1.map((m) => m.seq)).toEqual([1, 2, 3]);
    expect(m2.map((m) => m.seq)).toEqual([1, 2, 3]);
    expect(m1.every((m) => m.type === 'ball')).toBe(true);

    c1.close();
    c2.close();
  });

  it('replays missed balls in order and deduplicates concurrent live balls mid-replay', async () => {
    const port = await startTestServer({
      getBallsAfter: async (_matchId, sinceSeq) => {
        expect(sinceSeq).toBe(2);
        // Simulate DB replay latency during which seq=4 (dup) and seq=5 (new) arrive live
        await new Promise((r) => setTimeout(r, 60));
        return [makeBallMessage(4, true), makeBallMessage(3, true)]; // intentionally unsorted
      },
    });

    const client = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=2`);
    const receivedPromise = collectMessages(client, 4);

    await new Promise((res) => client.once('open', res));
    // Fire concurrent live deliveries DURING the 60ms DB replay window
    await new Promise((r) => setTimeout(r, 20));
    await publishBallEvent(makeBallMessage(4, false)); // duplicate of replayed ball
    await publishBallEvent(makeBallMessage(5, false)); // must follow replay without gap

    // Wait for replay flush to finish, then emit live seq=6
    await new Promise((r) => setTimeout(r, 80));
    await publishBallEvent(makeBallMessage(6, false));

    const received = await receivedPromise;
    expect(received.map((m) => m.seq)).toEqual([3, 4, 5, 6]);
    expect(received[0].replayed).toBe(true);
    expect(received[1].replayed).toBe(true);
    expect(received[2].replayed).toBe(false);
    expect(received[3].replayed).toBe(false);

    client.close();
  });

  it('delivers chat_message and ball_commentary events over /ws cleanly', async () => {
    const port = await startTestServer({ getBallsAfter: async () => [] });
    const client = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    await new Promise((res) => client.once('open', res));
    await new Promise((r) => setTimeout(r, 40));

    const p = collectMessages(client, 2);
    await publishRealtimeEvent({
      type: 'chat_message',
      matchId: 'demo',
      message: {
        id: 'm-1',
        matchId: 'demo',
        user: { id: 'u-1', username: 'fan_1', role: 'FAN' },
        body: 'What a shot!',
        moderationStatus: 'APPROVED',
        createdAt: new Date().toISOString(),
      },
      timestamp: new Date().toISOString(),
    });
    await publishRealtimeEvent({
      type: 'ball_commentary',
      matchId: 'demo',
      cycleNumber: 1,
      ballId: 'ball-1',
      seq: 1,
      text: '0.1: Cracking drive through covers!',
      source: 'FALLBACK',
      timestamp: new Date().toISOString(),
    });

    const events = (await p) as unknown as Array<{ type: string }>;
    expect(events.map((e) => e.type)).toEqual(['chat_message', 'ball_commentary']);
    client.close();
  });

  it('rejects /ws upgrades from untrusted browser Origin with HTTP 403', async () => {
    const port = await startTestServer({ getBallsAfter: async () => [] });

    const statusCode = await new Promise<number>((resolve, reject) => {
      const client = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`, {
        headers: { origin: 'https://evil.example.com' },
      });
      client.once('unexpected-response', (_req, res) => {
        resolve(res.statusCode ?? 0);
        client.terminate();
      });
      client.once('open', () => {
        client.close();
        reject(new Error('Expected upgrade rejection for untrusted Origin'));
      });
      client.once('error', reject);
    });

    expect(statusCode).toBe(403);
  });

  it('closes /ws connections with invalid matchId using code 1008', async () => {
    const port = await startTestServer({ getBallsAfter: async () => [] });

    const result = await new Promise<{ code: number; errorCode: string | null }>((resolve, reject) => {
      const client = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=bad!id&since=0`);
      let errorCode: string | null = null;
      client.on('message', (data) => {
        const parsed = JSON.parse(data.toString()) as { type?: string; code?: string };
        if (parsed.type === 'error' && parsed.code) {
          errorCode = parsed.code;
        }
      });
      client.once('close', (code) => {
        resolve({ code, errorCode });
      });
      client.once('error', reject);
    });

    expect(result.errorCode).toBe('INVALID_MATCH_ID');
    expect(result.code).toBe(1008);
  });
});

