import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default('0.0.0.0'),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v) => v === 'true' || v === '1'),

  MONGODB_URI: z
    .string()
    .trim()
    .min(1)
    .default('mongodb://localhost:27017/krikbuzz_live'),
  // Empty/omitted disables Redis cleanly (single-instance fallback mode)
  REDIS_URL: z
    .string()
    .optional()
    .transform((v) => v?.trim() ?? ''),

  JWT_ACCESS_SECRET: z.string().min(16).default('dev-only-access-secret-change-in-production-32chars'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev-only-refresh-secret-change-in-production-32chars'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('7d'),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true' || v === '1'),
  COOKIE_SAME_SITE: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : typeof v === 'string' ? v.trim().toLowerCase() : v),
    z.enum(['lax', 'strict', 'none']).optional().default('lax')
  ),

  DEMO_MATCH_ID: z.string().default('demo'),
  SIM_AUTO_START: z
    .string()
    .optional()
    .transform((v) => v !== 'false' && v !== '0'),
  SIM_INTERVAL_MS: z.coerce.number().int().min(1000).max(30000).default(3000),
  SIM_INNINGS_BREAK_MS: z.coerce.number().int().min(2000).max(120000).default(10000),
  SIM_INTERMISSION_MS: z.coerce.number().int().min(3000).max(300000).default(20000),

  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(8000),
  GEMINI_COMMENTARY_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
  GEMINI_COMMENTARY_MAX_CONCURRENT: z.coerce.number().int().min(1).max(10).default(3),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

const DEV_ACCESS_DEFAULT = 'dev-only-access-secret-change-in-production-32chars';
const DEV_REFRESH_DEFAULT = 'dev-only-refresh-secret-change-in-production-32chars';

if (env.NODE_ENV === 'production') {
  if (!process.env.MONGODB_URI || !process.env.MONGODB_URI.trim()) {
    console.error(
      'CONFIG ERROR: Production requires MONGODB_URI to be set explicitly (cannot fall back to localhost).'
    );
    process.exit(1);
  }
  if (
    env.JWT_ACCESS_SECRET === DEV_ACCESS_DEFAULT ||
    env.JWT_REFRESH_SECRET === DEV_REFRESH_DEFAULT ||
    env.JWT_ACCESS_SECRET.length < 32 ||
    env.JWT_REFRESH_SECRET.length < 32 ||
    env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET
  ) {
    console.error(
      'SECURITY ERROR: Production requires distinct JWT_ACCESS_SECRET and JWT_REFRESH_SECRET (>= 32 chars).'
    );
    process.exit(1);
  }
}

export const allowedOrigins = env.CLIENT_ORIGIN.split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

if (
  env.NODE_ENV === 'production' &&
  allowedOrigins.every((o) => /localhost|127\.0\.0\.1/i.test(o))
) {
  console.warn(
    'CONFIG WARNING: CLIENT_ORIGIN points to localhost in production. Set CLIENT_ORIGIN to your deployed frontend URL for CORS and WebSockets.'
  );
}
