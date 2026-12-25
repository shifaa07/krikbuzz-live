import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import type { Server } from 'socket.io';

function makeQuery<T>(resolveFn: () => T | Promise<T>) {
  const q: any = {
    select: () => q,
    sort: () => q,
    limit: () => q,
    lean: () => Promise.resolve(resolveFn()),
    then: (onFulfilled: any, onRejected: any) => Promise.resolve(resolveFn()).then(onFulfilled, onRejected),
  };
  return q;
}

const mem = vi.hoisted(() => {
  const users: any[] = [];
  const refreshTokens: any[] = [];
  const predictions: any[] = [];
  const chatMessages: any[] = [];
  const askAiLogs: any[] = [];
  const auditLogs: any[] = [];
  const leaderboardEntries: any[] = [];
  const balls: any[] = [];
  const commentaries: any[] = [];

  const teamA = {
    _id: 'team-ind',
    code: 'IND',
    name: 'INDIA',
    shortName: 'IND',
    flagCode: 'IN',
    primaryHex: '#0E4AA8',
    secondaryHex: '#071E4A',
    accentHex: '#38BDF8',
  };

  const teamB = {
    _id: 'team-aus',
    code: 'AUS',
    name: 'AUSTRALIA',
    shortName: 'AUS',
    flagCode: 'AU',
    primaryHex: '#236B14',
    secondaryHex: '#0D2B08',
    accentHex: '#84CC16',
  };

  const players = [
    { _id: 'p-rohit', teamId: 'team-ind', fullName: 'Rohit Sharma', shortName: 'R. Sharma', role: 'BAT', battingOrder: 1, bowlingStyle: null },
    { _id: 'p-gill', teamId: 'team-ind', fullName: 'Shubman Gill', shortName: 'S. Gill', role: 'BAT', battingOrder: 2, bowlingStyle: null },
    { _id: 'p-kohli', teamId: 'team-ind', fullName: 'Virat Kohli', shortName: 'V. Kohli', role: 'BAT', battingOrder: 3, bowlingStyle: null },
    { _id: 'p-head', teamId: 'team-aus', fullName: 'Travis Head', shortName: 'T. Head', role: 'BAT', battingOrder: 1, bowlingStyle: null },
    { _id: 'p-starc', teamId: 'team-aus', fullName: 'Mitchell Starc', shortName: 'M. Starc', role: 'BOWL', battingOrder: 9, bowlingStyle: 'Left-arm fast' },
  ];

  const match: any = {
    _id: 'demo',
    slug: 'india-vs-australia-demo',
    seriesName: 'CHAMPIONS TROPHY 2025',
    format: 'T20',
    oversLimit: 20,
    venue: 'M. CHINNASWAMY STADIUM, BENGALURU',
    scheduledAt: new Date('2025-06-15T14:00:00Z'),
    status: 'LIVE',
    cycleNumber: 1,
    teamAId: teamA._id,
    teamBId: teamB._id,
    tossWinnerTeamId: teamA._id,
    tossDecision: 'BAT',
    currentInningsNumber: 1,
    lastSeq: 1,
    simEnabled: true,
    simIntervalMs: 3000,
    resultText: null,
    createdAt: new Date(),
  };

  const innings: any[] = [
    {
      _id: 'inn-1',
      matchId: 'demo',
      cycleNumber: 1,
      inningsNumber: 1,
      battingTeamId: teamA._id,
      bowlingTeamId: teamB._id,
      runs: 4,
      wickets: 0,
      legalBalls: 1,
      extrasTotal: 0,
      wides: 0,
      noBalls: 0,
      byes: 0,
      legByes: 0,
      target: null,
      strikerId: 'p-rohit',
      nonStrikerId: 'p-gill',
      currentBowlerId: 'p-starc',
      freeHit: false,
      partnershipRuns: 4,
      partnershipBalls: 1,
      completed: false,
    },
  ];

  let idSeq = 1;
  const nextId = (prefix: string) => `${prefix}-${idSeq++}`;

  const reset = () => {
    users.length = 0;
    refreshTokens.length = 0;
    predictions.length = 0;
    chatMessages.length = 0;
    askAiLogs.length = 0;
    auditLogs.length = 0;
    leaderboardEntries.length = 0;
    balls.length = 0;
    commentaries.length = 0;
    match.status = 'LIVE';
    match.cycleNumber = 1;
    match.lastSeq = 1;
    match.simEnabled = true;
    match.simIntervalMs = 3000;
    balls.push({
      _id: 'ball-1',
      matchId: 'demo',
      cycleNumber: 1,
      inningsId: 'inn-1',
      seq: 1,
      overNumber: 0,
      ballInOver: 1,
      deliveryIndex: 1,
      isLegal: true,
      batterId: 'p-rohit',
      nonStrikerId: 'p-gill',
      bowlerId: 'p-starc',
      runsOffBat: 4,
      extraType: 'NONE',
      extraRuns: 0,
      totalRuns: 4,
      isFour: true,
      isSix: false,
      isWicket: false,
      wicketType: null,
      dismissedPlayerId: null,
      scoreAfter: 4,
      wicketsAfter: 0,
      createdAt: new Date(),
    });
    commentaries.push({
      _id: 'comm-1',
      ballId: 'ball-1',
      text: '0.1: CRACKING FOUR! Rohit drives Starc.',
      source: 'FALLBACK',
      tone: null,
      createdAt: new Date(),
    });
  };

  return {
    users,
    refreshTokens,
    predictions,
    chatMessages,
    askAiLogs,
    auditLogs,
    leaderboardEntries,
    balls,
    commentaries,
    teamA,
    teamB,
    players,
    match,
    innings,
    reset,
    nextId,
  };
});

vi.mock('../src/config/db.js', () => ({
  connectDatabase: vi.fn(async () => {}),
  checkDatabaseHealth: vi.fn(async () => true),
  closeDatabase: vi.fn(async () => {}),
}));

vi.mock('../src/config/redis.js', () => ({
  redis: { get: vi.fn(), set: vi.fn(), del: vi.fn() },
  redisPub: {},
  redisSub: {},
  isRedisAvailable: () => false,
  checkRedisHealth: vi.fn(async () => false),
  initRedis: vi.fn(async () => false),
  closeRedis: vi.fn(async () => {}),
}));

vi.mock('../src/models/index.js', () => {
  const UserModel = {
    findOne: vi.fn((filter: any) =>
      makeQuery(() =>
        mem.users.find(
          (u) =>
            (filter.email && u.email === filter.email) ||
            (filter.username && u.username === filter.username)
        ) ?? null
      )
    ),
    findById: vi.fn((id: string) =>
      makeQuery(() => mem.users.find((u) => u._id === id) ?? null)
    ),
    find: vi.fn((filter: any) =>
      makeQuery(() =>
        filter?._id?.$in
          ? mem.users.filter((u) => filter._id.$in.includes(u._id))
          : [...mem.users]
      )
    ),
    create: vi.fn(async (data: any) => {
      const doc = {
        _id: mem.nextId('user'),
        isMuted: false,
        mutedUntil: null,
        createdAt: new Date(),
        ...data,
      };
      mem.users.push(doc);
      return doc;
    }),
    updateOne: vi.fn(async (filter: any, update: any) => {
      const u = mem.users.find((x) => x._id === filter._id);
      if (u && update.$set) Object.assign(u, update.$set);
      return { modifiedCount: u ? 1 : 0 };
    }),
    countDocuments: vi.fn(async () => mem.users.length),
  };

  const RefreshTokenModel = {
    create: vi.fn(async (data: any) => {
      const doc = { _id: mem.nextId('rt'), revokedAt: null, createdAt: new Date(), ...data };
      mem.refreshTokens.push(doc);
      return doc;
    }),
    findOneAndUpdate: vi.fn((filter: any, update: any) =>
      makeQuery(() => {
        const rt = mem.refreshTokens.find(
          (t) =>
            t.tokenHash === filter.tokenHash &&
            t.revokedAt === null &&
            (!filter.expiresAt?.$gt || t.expiresAt > filter.expiresAt.$gt)
        );
        if (!rt) return null;
        const snapshot = { ...rt };
        if (update.$set) Object.assign(rt, update.$set);
        return snapshot;
      })
    ),
    updateMany: vi.fn(async (filter: any, update: any) => {
      let modifiedCount = 0;
      for (const t of mem.refreshTokens) {
        if (t.tokenHash === filter.tokenHash && t.revokedAt === null) {
          if (update.$set) Object.assign(t, update.$set);
          modifiedCount++;
        }
      }
      return { modifiedCount };
    }),
  };

  const TeamModel = {
    findById: vi.fn((id: string) =>
      makeQuery(() =>
        id === mem.teamA._id ? mem.teamA : id === mem.teamB._id ? mem.teamB : null
      )
    ),
  };

  const PlayerModel = {
    find: vi.fn((filter: any) =>
      makeQuery(() => mem.players.filter((p) => !filter?.teamId || p.teamId === filter.teamId))
    ),
  };

  const MatchModel = {
    find: vi.fn(() => makeQuery(() => [mem.match])),
    findById: vi.fn((id: string) => makeQuery(() => (id === 'demo' ? mem.match : null))),
    exists: vi.fn(async (filter: any) => (filter._id === 'demo' ? { _id: 'demo' } : null)),
    findOneAndUpdate: vi.fn((filter: any, update: any) =>
      makeQuery(() => {
        if (filter._id !== 'demo') return null;
        if (filter.status?.$in && !filter.status.$in.includes(mem.match.status)) return null;
        if (update.$inc) {
          for (const [k, v] of Object.entries(update.$inc)) {
            mem.match[k] = (mem.match[k] ?? 0) + Number(v);
          }
        }
        if (update.$set) Object.assign(mem.match, update.$set);
        return { ...mem.match };
      })
    ),
    updateOne: vi.fn(async (filter: any, update: any) => {
      if (filter._id === 'demo' && update.$set) Object.assign(mem.match, update.$set);
      return { modifiedCount: filter._id === 'demo' ? 1 : 0 };
    }),
  };

  const InningsModel = {
    find: vi.fn(() => makeQuery(() => mem.innings)),
    findOne: vi.fn((filter: any) =>
      makeQuery(() =>
        mem.innings.find(
          (i) =>
            i.matchId === filter.matchId &&
            i.cycleNumber === filter.cycleNumber &&
            i.inningsNumber === filter.inningsNumber
        ) ?? null
      )
    ),
  };

  const BallModel = {
    find: vi.fn((filter: any) =>
      makeQuery(() => {
        let list = [...mem.balls];
        if (filter?.seq?.$gt !== undefined) list = list.filter((b) => b.seq > filter.seq.$gt);
        if (filter?.seq?.$lt !== undefined) list = list.filter((b) => b.seq < filter.seq.$lt);
        return list;
      })
    ),
  };

  const CommentaryModel = {
    find: vi.fn((filter: any) =>
      makeQuery(() =>
        filter?.ballId?.$in
          ? mem.commentaries.filter((c) => filter.ballId.$in.includes(c.ballId))
          : [...mem.commentaries]
      )
    ),
  };

  const PredictionModel = {
    findOne: vi.fn((filter: any) =>
      makeQuery(() =>
        mem.predictions.find(
          (p) =>
            p.userId === filter.userId &&
            p.matchId === filter.matchId &&
            p.cycleNumber === filter.cycleNumber &&
            p.inningsNumber === filter.inningsNumber &&
            p.targetOverNumber === filter.targetOverNumber
        ) ?? null
      )
    ),
    create: vi.fn(async (data: any) => {
      const dup = mem.predictions.find(
        (p) =>
          p.userId === data.userId &&
          p.matchId === data.matchId &&
          p.cycleNumber === data.cycleNumber &&
          p.inningsNumber === data.inningsNumber &&
          p.targetOverNumber === data.targetOverNumber
      );
      if (dup) {
        throw Object.assign(new Error('Duplicate key'), { code: 11000 });
      }
      const doc = { _id: mem.nextId('pred'), createdAt: new Date(), ...data };
      mem.predictions.push(doc);
      return doc;
    }),
    find: vi.fn((filter: any) =>
      makeQuery(() => mem.predictions.filter((p) => !filter?.userId || p.userId === filter.userId))
    ),
    countDocuments: vi.fn(async () => mem.predictions.length),
  };

  const LeaderboardEntryModel = {
    find: vi.fn(() => makeQuery(() => [...mem.leaderboardEntries])),
  };

  const ChatMessageModel = {
    find: vi.fn((filter: any) =>
      makeQuery(() =>
        mem.chatMessages.filter((m) => {
          if (filter.matchId && m.matchId !== filter.matchId) return false;
          if (filter.moderationStatus?.$in) return filter.moderationStatus.$in.includes(m.moderationStatus);
          if (typeof filter.moderationStatus === 'string') return m.moderationStatus === filter.moderationStatus;
          return true;
        })
      )
    ),
    findById: vi.fn((id: string) =>
      makeQuery(() => mem.chatMessages.find((m) => m._id === id) ?? null)
    ),
    findByIdAndUpdate: vi.fn((id: string, update: any) =>
      makeQuery(() => {
        const m = mem.chatMessages.find((x) => x._id === id);
        if (!m) return null;
        if (update.$set) Object.assign(m, update.$set);
        return { ...m };
      })
    ),
    create: vi.fn(async (data: any) => {
      const doc = { _id: mem.nextId('msg'), createdAt: new Date(), ...data };
      mem.chatMessages.push(doc);
      return doc;
    }),
    updateOne: vi.fn(async (filter: any, update: any) => {
      const m = mem.chatMessages.find((x) => x._id === filter._id);
      if (m && update.$set) Object.assign(m, update.$set);
      return { modifiedCount: m ? 1 : 0 };
    }),
    countDocuments: vi.fn(async (filter: any) => {
      if (filter?.moderationStatus?.$in) {
        return mem.chatMessages.filter((m) => filter.moderationStatus.$in.includes(m.moderationStatus)).length;
      }
      return mem.chatMessages.length;
    }),
  };

  const AskAiLogModel = {
    create: vi.fn(async (data: any) => {
      const doc = { _id: mem.nextId('ask'), createdAt: new Date(), ...data };
      mem.askAiLogs.push(doc);
      return doc;
    }),
    find: vi.fn((filter: any) =>
      makeQuery(() => mem.askAiLogs.filter((r) => r.userId === filter.userId))
    ),
  };

  const SimulationAuditLogModel = {
    create: vi.fn(async (data: any) => {
      const doc = { _id: mem.nextId('audit'), createdAt: new Date(), ...data };
      mem.auditLogs.push(doc);
      return doc;
    }),
    find: vi.fn(() => makeQuery(() => [...mem.auditLogs])),
  };

  return {
    UserModel,
    RefreshTokenModel,
    TeamModel,
    PlayerModel,
    MatchModel,
    InningsModel,
    BallModel,
    CommentaryModel,
    FallOfWicketModel: {},
    PredictionModel,
    LeaderboardEntryModel,
    ChatMessageModel,
    AskAiLogModel,
    SimulationAuditLogModel,
  };
});

import { createApp } from '../src/app.js';
import { reserveNextBallSeq } from '../src/modules/simulator/simulator.service.js';

const emitted: Array<{ room: string; event: string; payload: unknown }> = [];
const mockIO = {
  engine: { clientsCount: 3 },
  to: (room: string) => ({
    emit: (event: string, payload: unknown) => {
      emitted.push({ room, event, payload });
    },
  }),
} as unknown as Server;

const app = createApp(() => mockIO);

async function seedAdminUser() {
  const hash = await bcrypt.hash('AdminPass!2025', 12);
  mem.users.push({
    _id: 'user-admin-1',
    email: 'admin@krikbuzz.live',
    username: 'krikbuzz_admin',
    passwordHash: hash,
    role: 'ADMIN',
    isMuted: false,
    mutedUntil: null,
    createdAt: new Date(),
  });
}

describe('Krikbuzz Live MongoDB + Mongoose Backend — REST API Contract Tests', () => {
  beforeEach(() => {
    mem.reset();
    emitted.length = 0;
  });

  it('atomically increments ball sequence numbers via reserveNextBallSeq()', async () => {
    const r1 = await reserveNextBallSeq('demo');
    const r2 = await reserveNextBallSeq('demo');
    const r3 = await reserveNextBallSeq('demo');
    expect(r1?.seq).toBe(2);
    expect(r2?.seq).toBe(3);
    expect(r3?.seq).toBe(4);

    // Paused match must NOT advance sequence
    mem.match.status = 'PAUSED';
    expect(await reserveNextBallSeq('demo')).toBeNull();
  });

  it('serves /api/health, /api/ready, 404 envelope, and 400 on malformed JSON', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.ok).toBe(true);

    const ready = await request(app).get('/api/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.data.database).toBe(true);

    const missing = await request(app).get('/api/does-not-exist');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');

    const badJson = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{broken');
    expect(badJson.status).toBe(400);
    expect(badJson.body.error.code).toBe('INVALID_JSON');
  });

  it('runs complete auth lifecycle with bcrypt + JWT + rotating HttpOnly refresh cookie', async () => {
    const badReg = await request(app)
      .post('/api/auth/register')
      .send({ email: 'fan1@example.com', username: 'fan_one', password: '123' });
    expect(badReg.status).toBe(400);

    const reg = await request(app)
      .post('/api/auth/register')
      .send({ email: 'fan1@example.com', username: 'fan_one', password: 'StrongPassword!1' });
    expect(reg.status).toBe(201);
    expect(reg.body.data.user.role).toBe('FAN');
    expect(mem.users[0].passwordHash.startsWith('$2b$')).toBe(true);

    const dup = await request(app)
      .post('/api/auth/register')
      .send({ email: 'fan1@example.com', username: 'fan_two', password: 'StrongPassword!1' });
    expect(dup.status).toBe(409);

    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'fan1@example.com', password: 'WrongPassword!' });
    expect(badLogin.status).toBe(401);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'fan1@example.com', password: 'StrongPassword!1' });
    expect(login.status).toBe(200);
    const accessToken = login.body.data.accessToken;
    const refreshCookie = (login.headers['set-cookie'] as string[])[0];

    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('fan1@example.com');

    const refreshed = await request(app).post('/api/auth/refresh').set('Cookie', refreshCookie);
    expect(refreshed.status).toBe(200);
    expect((await request(app).post('/api/auth/refresh').set('Cookie', refreshCookie)).status).toBe(401);

    const newCookie = (refreshed.headers['set-cookie'] as string[])[0];
    expect((await request(app).post('/api/auth/logout').set('Cookie', newCookie)).status).toBe(200);
  });

  it('serves match snapshots, scorecards, replay balls, commentary, and validates query params', async () => {
    const list = await request(app).get('/api/matches');
    expect(list.status).toBe(200);
    expect(list.body.data[0].id).toBe('demo');

    const snap = await request(app).get('/api/matches/demo');
    expect(snap.status).toBe(200);
    expect(snap.body.data.match.teamA.code).toBe('IND');
    expect(snap.body.data.innings[0].runs).toBe(4);

    expect((await request(app).get('/api/matches/unknown')).status).toBe(404);

    const sc = await request(app).get('/api/matches/demo/scorecard');
    expect(sc.status).toBe(200);
    expect(sc.body.data.innings[0].batting.length).toBeGreaterThan(0);

    const balls = await request(app).get('/api/matches/demo/balls?fromSeq=0&limit=10');
    expect(balls.status).toBe(200);
    expect(balls.body.data.balls).toHaveLength(1);

    expect((await request(app).get('/api/matches/demo/balls?limit=999')).status).toBe(400);

    const comm = await request(app).get('/api/matches/demo/commentary?limit=10');
    expect(comm.status).toBe(200);
    expect(comm.body.data[0].commentary.text).toContain('CRACKING FOUR');
  });

  it('enforces one prediction per user/match/innings/over, over lock, chat moderation, Ask AI & leaderboard', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .send({ email: 'picker@example.com', username: 'picker_1', password: 'StrongPassword!1' });
    const fanToken = reg.body.data.accessToken;

    const active = await request(app).get('/api/matches/demo/predictions/active');
    expect(active.status).toBe(200);
    expect(active.body.data.window.targetOverNumber).toBe(1);

    expect(
      (
        await request(app)
          .post('/api/matches/demo/predictions')
          .send({ inningsNumber: 1, targetOverNumber: 1, kind: 'OVER_RUNS_BUCKET', choice: '6-10' })
      ).status
    ).toBe(401);

    expect(
      (
        await request(app)
          .post('/api/matches/demo/predictions')
          .set('Authorization', `Bearer ${fanToken}`)
          .send({ inningsNumber: 1, targetOverNumber: 0, kind: 'OVER_RUNS_BUCKET', choice: '6-10' })
      ).status
    ).toBe(409);

    // First pick for Over 2 (index 1)
    const first = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ inningsNumber: 1, targetOverNumber: 1, kind: 'OVER_RUNS_BUCKET', choice: '6-10' });
    expect(first.status).toBe(201);

    // Second pick for SAME user + match + innings + over must be REJECTED (409 DUPLICATE_PREDICTION)
    const dup = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ inningsNumber: 1, targetOverNumber: 1, kind: 'OVER_RUNS_BUCKET', choice: '11+' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_PREDICTION');
    expect(mem.predictions).toHaveLength(1);
    expect(mem.predictions[0].choice).toBe('6-10');

    const myPreds = await request(app)
      .get('/api/matches/demo/predictions/me')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(myPreds.status).toBe(200);
    expect(myPreds.body.data).toHaveLength(1);

    expect((await request(app).get('/api/matches/demo/leaderboard')).status).toBe(200);
    expect((await request(app).get('/api/matches/nope/leaderboard')).status).toBe(404);

    // Unauthenticated chat rejected (401)
    expect(
      (await request(app).post('/api/matches/demo/chat').send({ body: 'Hello!' })).status
    ).toBe(401);

    // Chat moderation rejection (spam flood) -> 422 CHAT_MODERATION_BLOCKED & NOT saved!
    const blocked = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ body: 'gooooooooooooooal' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe('CHAT_MODERATION_BLOCKED');
    expect(mem.chatMessages).toHaveLength(0);

    const okChat = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ body: 'Brilliant cover drive from Rohit!' });
    expect(okChat.status).toBe(201);
    expect(emitted.some((e) => e.event === 'chat:message')).toBe(true);
    expect((await request(app).get('/api/matches/demo/chat')).body.data).toHaveLength(1);

    // Enforce backend rate limit: max 5 messages per user within 10 seconds -> 6th returns 429
    const rlUser = await request(app)
      .post('/api/auth/register')
      .send({ email: 'rlfan@example.com', username: 'rl_fan_user', password: 'StrongPassword!1' });
    const rlToken = rlUser.body.data.accessToken;
    for (let i = 1; i <= 5; i++) {
      const r = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${rlToken}`)
        .send({ body: `Go India cheer #${i}!` });
      expect(r.status).toBe(201);
    }
    const sixth = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${rlToken}`)
      .send({ body: 'Too fast message #6' });
    expect(sixth.status).toBe(429);
    expect(sixth.body.error.code).toBe('RATE_LIMITED');

    // Ask AI: live match, general cricket, out-of-scope refusal, & preserved history structure
    const ask = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ question: 'Who is leading the batting right now?' });
    expect(ask.status).toBe(201);
    expect(ask.body.data.groundedBallSeq).toBe(1);
    expect(ask.body.data.category).toBe('LIVE_MATCH');

    const general = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ question: 'What is a no-ball?' });
    expect(general.status).toBe(201);
    expect(general.body.data.category).toBe('GENERAL_CRICKET');
    expect(general.body.data.answer.toLowerCase()).toContain('penalty run');

    const unsupported = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ question: 'Who won the FIFA World Cup in 1998?' });
    expect(unsupported.status).toBe(201);
    expect(unsupported.body.data.category).toBe('OUT_OF_SCOPE');
    expect(unsupported.body.data.answer).toContain('Please ask me something related to cricket.');

    expect((await request(app).get('/api/matches/demo/ask/history').set('Authorization', `Bearer ${fanToken}`)).body.data).toHaveLength(3);
  });

  it('enforces strict ADMIN RBAC on all /api/admin endpoints', async () => {
    await seedAdminUser();

    const fanReg = await request(app)
      .post('/api/auth/register')
      .send({ email: 'fan_rbac@example.com', username: 'fan_rbac', password: 'StrongPassword!1' });
    const fanToken = fanReg.body.data.accessToken;

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@krikbuzz.live', password: 'AdminPass!2025' });
    const adminToken = adminLogin.body.data.accessToken;

    expect((await request(app).get('/api/admin/overview')).status).toBe(401);
    expect((await request(app).get('/api/admin/overview').set('Authorization', `Bearer ${fanToken}`)).status).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/admin/matches/demo/simulate')
          .set('Authorization', `Bearer ${fanToken}`)
          .send({ action: 'PAUSE' })
      ).status
    ).toBe(403);

    const ov = await request(app).get('/api/admin/overview').set('Authorization', `Bearer ${adminToken}`);
    expect(ov.status).toBe(200);
    expect(ov.body.data.demoMatch.id).toBe('demo');

    const sim = await request(app)
      .post('/api/admin/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'PAUSE' });
    expect(sim.status).toBe(200);
    expect(mem.match.status).toBe('PAUSED');

    mem.chatMessages.push({
      _id: 'flagged-1',
      matchId: 'demo',
      userId: fanReg.body.data.user.id,
      body: 'Borderline message',
      moderationStatus: 'FLAGGED',
      moderationReason: 'Held for review',
      flaggedByAi: true,
      createdAt: new Date(),
    });
    expect((await request(app).get('/api/admin/matches/demo/moderation').set('Authorization', `Bearer ${adminToken}`)).status).toBe(200);
    expect(
      (
        await request(app)
          .patch('/api/admin/chat/flagged-1')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ action: 'APPROVE' })
      ).status
    ).toBe(200);

    const audits = await request(app).get('/api/admin/audit-logs').set('Authorization', `Bearer ${adminToken}`);
    expect(audits.status).toBe(200);
    expect(audits.body.data.length).toBeGreaterThanOrEqual(2);
  });
});
