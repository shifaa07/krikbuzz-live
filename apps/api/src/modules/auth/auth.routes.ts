import { Router } from 'express';
import { registerSchema, loginSchema } from '@krikbuzz/shared';
import { env } from '../../config/env.js';
import { validateBody } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { createRateLimiter } from '../../middleware/rate-limit.js';
import {
  getUserProfile,
  loginUser,
  registerUser,
  revokeRefreshToken,
  rotateRefreshToken,
} from './auth.service.js';

export const authRouter = Router();

const REFRESH_COOKIE = 'kb_refresh';

const authLimiter = createRateLimiter({
  name: 'auth',
  limit: 15,
  windowSec: 15 * 60,
});

function setRefreshCookie(res: import('express').Response, token: string, expiresAt: Date) {
  const sameSite = env.COOKIE_SAME_SITE;
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite,
    secure: sameSite === 'none' ? true : env.COOKIE_SECURE,
    path: '/api/auth',
    expires: expiresAt,
  });
}

authRouter.post('/register', authLimiter, validateBody(registerSchema), async (req, res, next) => {
  try {
    const session = await registerUser(req.body, req.headers['user-agent']);
    setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
    res.status(201).json({
      ok: true,
      data: { accessToken: session.accessToken, user: session.user },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const session = await loginUser(req.body, req.headers['user-agent']);
    setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
    res.json({
      ok: true,
      data: { accessToken: session.accessToken, user: session.user },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const rawCookie = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    const session = await rotateRefreshToken(rawCookie, req.headers['user-agent']);
    setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
    res.json({
      ok: true,
      data: { accessToken: session.accessToken, user: session.user },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    const rawCookie = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    await revokeRefreshToken(rawCookie);
    res.clearCookie(REFRESH_COOKIE, {
      httpOnly: true,
      sameSite: env.COOKIE_SAME_SITE,
      secure: env.COOKIE_SAME_SITE === 'none' ? true : env.COOKIE_SECURE,
      path: '/api/auth',
    });
    res.json({ ok: true, data: { loggedOut: true } });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await getUserProfile(req.user!.id);
    res.json({ ok: true, data: { user } });
  } catch (err) {
    next(err);
  }
});

