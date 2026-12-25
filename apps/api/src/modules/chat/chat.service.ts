import type { ChatMessageDTO } from '@krikbuzz/shared';
import { ChatMessageModel, UserModel } from '../../models/index.js';
import { checkRateLimit } from '../../middleware/rate-limit.js';
import { moderateChatMessage } from '../ai/gemini.service.js';
import { AppError } from '../../middleware/error-handler.js';

const CHAT_RATE_LIMIT = 5;
const CHAT_RATE_WINDOW_SEC = 10;
const AUTO_MUTE_STRIKES = 3;
const AUTO_MUTE_DURATION_MS = 5 * 60 * 1000;

/**
 * Strips non-printable control characters, trims, and collapses excessive whitespace.
 */
export function sanitizeChatText(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function getApprovedChatMessages(
  matchId: string,
  limit = 50,
  before?: string
): Promise<ChatMessageDTO[]> {
  const filter: Record<string, unknown> = {
    matchId,
    moderationStatus: 'APPROVED',
  };
  if (before) {
    filter.createdAt = { $lt: new Date(before) };
  }

  const rows = await ChatMessageModel.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(100, Math.max(1, limit)))
    .lean();

  const userIds = Array.from(new Set(rows.map((r) => r.userId)));
  const users = userIds.length
    ? await UserModel.find({ _id: { $in: userIds } }).select('_id username role').lean()
    : [];
  const userById = new Map(users.map((u) => [u._id, u]));

  return rows.reverse().map((r) => {
    const u = userById.get(r.userId);
    return {
      id: r._id,
      matchId: r.matchId,
      user: {
        id: u?._id ?? r.userId,
        username: u?.username ?? 'fan',
        role: u?.role ?? 'FAN',
      },
      body: r.body,
      moderationStatus: r.moderationStatus,
      createdAt: new Date(r.createdAt).toISOString(),
    };
  });
}

export interface ProcessChatResult {
  accepted: boolean;
  httpStatus: 201 | 403 | 422 | 429;
  errorCode?: 'USER_MUTED' | 'RATE_LIMITED' | 'INVALID_MESSAGE' | 'CHAT_MODERATION_BLOCKED' | 'CHAT_MODERATION_FLAGGED';
  message?: ChatMessageDTO;
  reason?: string;
  retryAfterSec?: number;
  mutedUntil?: string | null;
}

/**
 * Validates, rate-limits (max 5 msgs / 10s per user), sanitizes, AI-moderates
 * BEFORE persistence, and stores only APPROVED messages in MongoDB.
 */
export async function processAndStoreChatMessage(params: {
  matchId: string;
  userId: string;
  body: string;
}): Promise<ProcessChatResult> {
  const user = await UserModel.findById(params.userId)
    .select('_id username role isMuted mutedUntil')
    .lean();
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  }

  if (user.isMuted && user.mutedUntil && user.mutedUntil > new Date()) {
    return {
      accepted: false,
      httpStatus: 403,
      errorCode: 'USER_MUTED',
      reason: `You are temporarily muted until ${user.mutedUntil.toLocaleTimeString()}`,
      mutedUntil: user.mutedUntil.toISOString(),
    };
  }

  if (user.isMuted && (!user.mutedUntil || user.mutedUntil <= new Date())) {
    await UserModel.updateOne(
      { _id: user._id },
      { $set: { isMuted: false, mutedUntil: null } }
    );
  }

  const sanitized = sanitizeChatText(params.body);
  if (!sanitized || sanitized.length > 280) {
    return {
      accepted: false,
      httpStatus: 422,
      errorCode: 'INVALID_MESSAGE',
      reason: 'Message must be between 1 and 280 characters after sanitization.',
    };
  }

  // Backend-enforced limit: maximum 5 messages per user within 10 seconds
  const rate = await checkRateLimit(`chat_10s:${user._id}`, CHAT_RATE_LIMIT, CHAT_RATE_WINDOW_SEC);
  if (!rate.allowed) {
    return {
      accepted: false,
      httpStatus: 429,
      errorCode: 'RATE_LIMITED',
      reason: `Rate limit exceeded (max 5 messages per 10 seconds). Wait ${rate.retryAfterSec}s.`,
      retryAfterSec: rate.retryAfterSec,
    };
  }

  // Moderate BEFORE saving or broadcasting
  const verdict = await moderateChatMessage(sanitized);

  if (verdict.status !== 'APPROVED') {
    const strikes = await checkRateLimit(`chat_mod_strikes:${user._id}`, AUTO_MUTE_STRIKES - 1, 300);
    let mutedUntil: string | null = null;
    if (!strikes.allowed) {
      const until = new Date(Date.now() + AUTO_MUTE_DURATION_MS);
      await UserModel.updateOne(
        { _id: user._id },
        { $set: { isMuted: true, mutedUntil: until } }
      );
      mutedUntil = until.toISOString();
    }

    return {
      accepted: false,
      httpStatus: 422,
      errorCode: verdict.status === 'FLAGGED' ? 'CHAT_MODERATION_FLAGGED' : 'CHAT_MODERATION_BLOCKED',
      reason: verdict.reason || 'Message rejected by moderation policy.',
      mutedUntil,
    };
  }

  const stored = await ChatMessageModel.create({
    matchId: params.matchId,
    userId: user._id,
    body: sanitized,
    moderationStatus: 'APPROVED',
    moderationReason: null,
    flaggedByAi: false,
  });

  return {
    accepted: true,
    httpStatus: 201,
    message: {
      id: stored._id,
      matchId: stored.matchId,
      user: {
        id: user._id,
        username: user.username,
        role: user.role,
      },
      body: stored.body,
      moderationStatus: stored.moderationStatus,
      createdAt: new Date(stored.createdAt).toISOString(),
    },
  };
}
