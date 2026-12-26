import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import type { UserRole } from '@krikbuzz/shared';
import { RefreshTokenModel, UserModel } from '../../models/index.js';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/error-handler.js';

const BCRYPT_ROUNDS = 12;

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function signAccessToken(user: { _id: string; email: string; username: string; role: UserRole }): string {
  return jwt.sign(
    {
      sub: user._id,
      email: user.email,
      username: user.username,
      role: user.role,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'] }
  );
}

function computeRefreshExpiry(): Date {
  const match = /^(\d+)\s*([mhd])$/i.exec(env.JWT_REFRESH_TTL.trim());
  if (match) {
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    const unitMs = unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000;
    if (amount > 0) {
      return new Date(Date.now() + amount * unitMs);
    }
  }
  return new Date(Date.now() + 7 * 86_400_000);
}

async function issueSession(
  user: { _id: string; email: string; username: string; role: UserRole },
  userAgent?: string
) {
  const accessToken = signAccessToken(user);
  const rawRefresh = crypto.randomBytes(48).toString('base64url');
  const tokenHash = hashToken(rawRefresh);
  const expiresAt = computeRefreshExpiry();

  await RefreshTokenModel.create({
    userId: user._id,
    tokenHash,
    userAgent: userAgent?.slice(0, 255) || null,
    expiresAt,
  });

  return {
    accessToken,
    refreshToken: rawRefresh,
    refreshExpiresAt: expiresAt,
    user: {
      id: user._id,
      email: user.email,
      username: user.username,
      role: user.role,
    },
  };
}

export async function registerUser(
  input: { email: string; username: string; password: string },
  userAgent?: string
) {
  const existingEmail = await UserModel.findOne({ email: input.email }).lean();
  if (existingEmail) {
    throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
  }
  const existingUsername = await UserModel.findOne({ username: input.username }).lean();
  if (existingUsername) {
    throw new AppError(409, 'USERNAME_EXISTS', 'That username is already taken');
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const user = await UserModel.create({
    email: input.email,
    username: input.username,
    passwordHash,
    role: 'FAN',
  });

  return issueSession(user, userAgent);
}

export async function loginUser(
  input: { email: string; password: string },
  userAgent?: string
) {
  const user = await UserModel.findOne({ email: input.email }).lean();
  if (!user) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }
  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }
  return issueSession(user, userAgent);
}

export async function rotateRefreshToken(rawToken: string | undefined, userAgent?: string) {
  if (!rawToken) {
    throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token missing');
  }
  const tokenHash = hashToken(rawToken);
  const record = await RefreshTokenModel.findOneAndUpdate(
    {
      tokenHash,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    },
    { $set: { revokedAt: new Date() } },
    { new: false }
  ).lean();

  if (!record) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Session expired. Please sign in again.');
  }

  const user = await UserModel.findById(record.userId).lean();
  if (!user) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Account no longer exists.');
  }

  return issueSession(user, userAgent);
}

export async function revokeRefreshToken(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  await RefreshTokenModel.updateMany(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

export async function getUserProfile(userId: string) {
  const user = await UserModel.findById(userId)
    .select('_id email username role isMuted mutedUntil createdAt')
    .lean();
  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }
  return {
    id: user._id,
    email: user.email,
    username: user.username,
    role: user.role,
    isMuted: user.isMuted,
    mutedUntil: user.mutedUntil,
    createdAt: user.createdAt,
  };
}
