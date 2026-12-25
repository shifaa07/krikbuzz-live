import { describe, expect, it } from 'vitest';
import {
  BallModel,
  ChatMessageModel,
  InningsModel,
  LeaderboardEntryModel,
  MatchModel,
  PredictionModel,
  RefreshTokenModel,
  UserModel,
} from '../src/models/index.js';

function hasUniqueIndex(
  indexes: Array<[Record<string, unknown>, Record<string, unknown>]>,
  expectedFields: Record<string, number>
): boolean {
  return indexes.some(([fields, options]) => {
    const keysMatch =
      Object.keys(fields).length === Object.keys(expectedFields).length &&
      Object.entries(expectedFields).every(([k, v]) => fields[k] === v);
    return keysMatch && options?.unique === true;
  });
}

describe('Mongoose models — schemas, validation & compound unique indexes', () => {
  it('enforces unique email and username on UserModel', () => {
    expect(UserModel.schema.path('email').options.unique).toBe(true);
    expect(UserModel.schema.path('username').options.unique).toBe(true);
    expect(UserModel.schema.path('email').options.lowercase).toBe(true);

    const invalidUser = new UserModel({
      email: 'bad@example.com',
      username: 'x', // too short (min 3)
      passwordHash: 'hash',
    });
    const err = invalidUser.validateSync();
    expect(err?.errors.username).toBeDefined();
  });

  it('configures TTL expiry index on RefreshTokenModel', () => {
    const indexes = RefreshTokenModel.schema.indexes();
    const ttl = indexes.find(([fields, opts]) => fields.expiresAt === 1 && opts?.expireAfterSeconds === 0);
    expect(ttl).toBeDefined();
  });

  it('enforces compound unique (matchId, cycleNumber, seq) on BallModel', () => {
    const indexes = BallModel.schema.indexes() as Array<[Record<string, unknown>, Record<string, unknown>]>;
    expect(hasUniqueIndex(indexes, { matchId: 1, cycleNumber: 1, seq: 1 })).toBe(true);

    const invalidBall = new BallModel({
      matchId: 'demo',
      cycleNumber: 1,
      inningsId: 'inn-1',
      seq: 0, // min is 1
      overNumber: 0,
      ballInOver: 1,
      deliveryIndex: 1,
      batterId: 'p1',
      nonStrikerId: 'p2',
      bowlerId: 'b1',
      scoreAfter: 0,
      wicketsAfter: 0,
    });
    expect(invalidBall.validateSync()?.errors.seq).toBeDefined();
  });

  it('enforces strictly ONE prediction per user, match, cycle, innings, and over on PredictionModel', () => {
    const indexes = PredictionModel.schema.indexes() as Array<[Record<string, unknown>, Record<string, unknown>]>;
    expect(
      hasUniqueIndex(indexes, {
        userId: 1,
        matchId: 1,
        cycleNumber: 1,
        inningsNumber: 1,
        targetOverNumber: 1,
      })
    ).toBe(true);
  });

  it('enforces unique constraints and indexes on Innings, LeaderboardEntry, Match, and ChatMessage', () => {
    const innIdx = InningsModel.schema.indexes() as Array<[Record<string, unknown>, Record<string, unknown>]>;
    expect(hasUniqueIndex(innIdx, { matchId: 1, cycleNumber: 1, inningsNumber: 1 })).toBe(true);

    const lbIdx = LeaderboardEntryModel.schema.indexes() as Array<[Record<string, unknown>, Record<string, unknown>]>;
    expect(hasUniqueIndex(lbIdx, { userId: 1, matchId: 1 })).toBe(true);

    const chatIdx = ChatMessageModel.schema.indexes() as Array<[Record<string, unknown>, Record<string, unknown>]>;
    expect(chatIdx.some(([f]) => f.matchId === 1 && f.moderationStatus === 1 && f.createdAt === -1)).toBe(true);

    expect(MatchModel.schema.path('slug').options.unique).toBe(true);
    expect(MatchModel.schema.path('lastSeq').options.default).toBe(0);
  });
});

