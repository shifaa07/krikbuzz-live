import express, { type Express } from 'express';

const DEV_ACCESS_DEFAULT = 'dev-only-access-secret-change-in-production-32chars';
const DEV_REFRESH_DEFAULT = 'dev-only-refresh-secret-change-in-production-32chars';

interface LoadedModules {
  expressApp: Express;
  connectDatabase: () => Promise<unknown>;
  initRedis: () => Promise<boolean>;
}

let modulesPromise: Promise<LoadedModules> | null = null;
let dbInitPromise: Promise<void> | null = null;

function getMissingOrInvalidEnvVars(): string[] {
  const issues: string[] = [];
  const mongo = process.env.MONGODB_URI?.trim() ?? '';
  if (!mongo) {
    issues.push('MONGODB_URI');
  }

  const access = process.env.JWT_ACCESS_SECRET ?? '';
  const refresh = process.env.JWT_REFRESH_SECRET ?? '';
  if (access.length < 32 || access === DEV_ACCESS_DEFAULT) {
    issues.push('JWT_ACCESS_SECRET (min 32 chars, non-default)');
  }
  if (refresh.length < 32 || refresh === DEV_REFRESH_DEFAULT) {
    issues.push('JWT_REFRESH_SECRET (min 32 chars, non-default)');
  }
  if (access && refresh && access === refresh) {
    issues.push('JWT_REFRESH_SECRET (must differ from JWT_ACCESS_SECRET)');
  }
  return issues;
}

function loadModules(): Promise<LoadedModules> {
  if (!modulesPromise) {
    modulesPromise = (async () => {
      const [{ connectDatabase }, { initRedis }, { createApp }] = await Promise.all([
        import('./config/db.js'),
        import('./config/redis.js'),
        import('./app.js'),
      ]);
      return {
        expressApp: createApp(() => null),
        connectDatabase,
        initRedis,
      };
    })().catch((err) => {
      modulesPromise = null;
      throw err;
    });
  }
  return modulesPromise;
}

function ensureDatabase(mods: LoadedModules): Promise<void> {
  if (!dbInitPromise) {
    dbInitPromise = (async () => {
      await mods.connectDatabase();
      await mods.initRedis();
    })().catch((err) => {
      dbInitPromise = null;
      throw err;
    });
  }
  return dbInitPromise;
}

/**
 * Vercel serverless Express entrypoint.
 * Validates required production env vars without crashing the runtime with an
 * opaque FUNCTION_INVOCATION_FAILED, then lazily imports and mounts the API app.
 * Keeps `src/server.ts` untouched for persistent hosts (Railway, Docker, local).
 */
const app = express();

app.use(async (req, res, next) => {
  const isProd = (process.env.NODE_ENV ?? 'production') === 'production';
  if (isProd) {
    const missing = getMissingOrInvalidEnvVars();
    if (missing.length > 0) {
      console.error('Vercel API config error — missing/invalid env vars:', missing);
      res.status(503).json({
        ok: false,
        error: {
          code: 'CONFIG_ERROR',
          message: 'Required server environment variables are missing or invalid.',
          details: { missingOrInvalid: missing },
        },
      });
      return;
    }
  }

  let mods: LoadedModules;
  try {
    mods = await loadModules();
  } catch (err) {
    console.error('Vercel API startup import failed:', err);
    res.status(503).json({
      ok: false,
      error: {
        code: 'STARTUP_ERROR',
        message: 'API failed to initialize. Check server logs.',
      },
    });
    return;
  }

  const urlPath = (req.url || '').split('?')[0];
  if (urlPath !== '/api/health' && urlPath !== '/api/ready') {
    try {
      await ensureDatabase(mods);
    } catch (err) {
      console.error('Vercel API database init failed:', err instanceof Error ? err.message : String(err));
      res.status(503).json({
        ok: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Database connection is temporarily unavailable.',
        },
      });
      return;
    }
  }

  mods.expressApp(req, res, next);
});

export default app;
