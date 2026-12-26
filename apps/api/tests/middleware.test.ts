import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { z, ZodError } from 'zod';
import { AppError, errorHandler, notFoundHandler } from '../src/middleware/error-handler.js';
import { validateBody, validateQuery } from '../src/middleware/validate.js';

function createMockRes() {
  const res = {
    statusCode: 200,
    payload: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.payload = body;
      return res;
    },
  };
  return res as unknown as Response & { statusCode: number; payload: unknown };
}

describe('errorHandler and notFoundHandler', () => {
  const req = {} as Request;
  const next = vi.fn() as NextFunction;

  it('formats AppError using its status code, code, message, and details', () => {
    const res = createMockRes();
    errorHandler(new AppError(409, 'OVER_LOCKED', 'Over is locked', { over: 5 }), req, res, next);
    expect(res.statusCode).toBe(409);
    expect(res.payload).toEqual({
      ok: false,
      error: { code: 'OVER_LOCKED', message: 'Over is locked', details: { over: 5 } },
    });
  });

  it('formats ZodError as 400 VALIDATION_ERROR with field errors', () => {
    const schema = z.object({ question: z.string().min(3) });
    const parsed = schema.safeParse({ question: 'hi' });
    expect(parsed.success).toBe(false);

    const res = createMockRes();
    errorHandler(parsed.error as ZodError, req, res, next);
    expect(res.statusCode).toBe(400);
    expect(res.payload).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_ERROR', message: 'Invalid request payload' },
    });
  });

  it('formats malformed JSON SyntaxError as 400 INVALID_JSON', () => {
    const err = Object.assign(new SyntaxError('Unexpected token'), { status: 400, body: '{bad' });
    const res = createMockRes();
    errorHandler(err, req, res, next);
    expect(res.statusCode).toBe(400);
    expect(res.payload).toEqual({
      ok: false,
      error: { code: 'INVALID_JSON', message: 'Malformed JSON request body' },
    });
  });

  it('formats MongoDB duplicate key (11000) as 409 CONFLICT', () => {
    const res = createMockRes();
    errorHandler({ code: 11000, keyValue: { email: 'a@b.com' } }, req, res, next);
    expect(res.statusCode).toBe(409);
    expect(res.payload).toEqual({
      ok: false,
      error: {
        code: 'CONFLICT',
        message: 'A record with the provided unique value already exists',
        details: { email: 'a@b.com' },
      },
    });
  });

  it('formats Mongoose ValidationError/CastError as 400 and unknown errors as 500', () => {
    const castErr = Object.assign(new Error('Cast failed'), { name: 'CastError' });
    const resCast = createMockRes();
    errorHandler(castErr, req, resCast, next);
    expect(resCast.statusCode).toBe(400);
    expect(resCast.payload).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });

    const resUnknown = createMockRes();
    errorHandler(new Error('boom'), req, resUnknown, next);
    expect(resUnknown.statusCode).toBe(500);
    expect(resUnknown.payload).toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred' },
    });
  });

  it('returns 404 NOT_FOUND from notFoundHandler', () => {
    const res = createMockRes();
    notFoundHandler(req, res);
    expect(res.statusCode).toBe(404);
    expect(res.payload).toEqual({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'Resource not found' },
    });
  });
});

describe('validateBody and validateQuery middleware', () => {
  it('replaces req.body with parsed data or forwards ZodError', () => {
    const schema = z.object({ name: z.string().trim().min(2) });
    const mw = validateBody(schema);

    const okReq = { body: { name: '  Virat  ' } } as Request;
    const okNext = vi.fn();
    mw(okReq, {} as Response, okNext);
    expect(okReq.body).toEqual({ name: 'Virat' });
    expect(okNext).toHaveBeenCalledWith();

    const badReq = { body: { name: 'x' } } as Request;
    const badNext = vi.fn();
    mw(badReq, {} as Response, badNext);
    expect(badNext.mock.calls[0]?.[0]).toBeInstanceOf(ZodError);
  });

  it('coerces req.query values or forwards ZodError', () => {
    const schema = z.object({ limit: z.coerce.number().int().min(1).max(100) });
    const mw = validateQuery(schema);

    const okReq = { query: { limit: '25' } } as unknown as Request;
    const okNext = vi.fn();
    mw(okReq, {} as Response, okNext);
    expect(okReq.query).toEqual({ limit: 25 });
    expect(okNext).toHaveBeenCalledWith();

    const badReq = { query: { limit: '999' } } as unknown as Request;
    const badNext = vi.fn();
    mw(badReq, {} as Response, badNext);
    expect(badNext.mock.calls[0]?.[0]).toBeInstanceOf(ZodError);
  });
});
