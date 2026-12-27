# Krikbuzz Live — Deployment & Operations Guide

## 1. Architecture Summary

| Service | Stack | Default Port |
| :--- | :--- | :--- |
| `web` | React 19 + Vite + TypeScript + Tailwind CSS + Nginx | `8080` (Docker) / `5173` (dev) |
| `api` | Node.js + Express + Socket.IO + Mongoose + Redis + Gemini | `4000` |
| `mongo` | MongoDB 7 | `27017` |
| `redis` | Redis 7 (Socket.IO adapter, distributed lock, rate limits, cache) | `6379` |

> **Security:** `GEMINI_API_KEY`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `MONGODB_URI`, and `REDIS_URL` are strictly **server-side** environment variables inside `apps/api`. Never prefix them with `VITE_` or commit `.env` files.

---

## 2. Local Development Setup

### Option A — Docker Compose (Recommended when Docker Desktop is installed)

```bash
cp .env.example .env
docker compose up --build -d
# Seed the always-live `demo` match (teams, players, match & innings only)
docker compose exec api node apps/api/dist/db/seed.js
```

Open `http://localhost:8080` (Web) and `http://localhost:4000/api/health` (API).

### Option B — Cloud MongoDB Atlas + Upstash Redis (No Docker required)

1. Provision a MongoDB Atlas cluster and an Upstash Redis instance.
2. Copy `.env.example` to `apps/api/.env` and fill in `MONGODB_URI`, `REDIS_URL`, strong JWT secrets, and optionally `GEMINI_API_KEY`.
3. Install, build shared contracts, seed MongoDB (creates indexes automatically):

```bash
npm install
npm run build:shared
npm run db:seed
```

4. Start the API:

```bash
npm run dev:api
```

> **Note:** `npm run db:seed` intentionally does not create fake user accounts. Register real fan accounts via `/register` or `POST /api/auth/register`.

---

## 3. Environment Variables Reference

| Variable | Required | Default | Notes |
| :--- | :--- | :--- | :--- |
| `MONGODB_URI` | Yes | `mongodb://localhost:27017/krikbuzz_live` | MongoDB / Atlas connection string |
| `REDIS_URL` | Recommended | `redis://localhost:6379` | Required for multi-instance Socket.IO scaling & distributed simulator lock |
| `JWT_ACCESS_SECRET` | Yes (prod) | dev fallback | Generate ≥ 32 random bytes |
| `JWT_REFRESH_SECRET` | Yes (prod) | dev fallback | Generate ≥ 32 random bytes (different from access secret) |
| `COOKIE_SECURE` | Yes (HTTPS) | `false` | Set `true` behind HTTPS/TLS |
| `CLIENT_ORIGIN` | Yes | `http://localhost:5173` | Comma-separated allowed CORS origins for REST + Socket.IO |
| `TRUST_PROXY` | Behind LB | `false` | Set `true` behind Nginx/Render/Fly/Cloudflare |
| `GEMINI_API_KEY` | Optional | empty | Enables Gemini commentary, AI chat moderation & Ask the Match (graceful fallbacks active if omitted) |
| `GEMINI_MODEL` | Optional | `gemini-3.5-flash-lite` | Configurable Gemini model |
| `GEMINI_TIMEOUT_MS` | Optional | `8000` | Timeout (ms) for Ask the Match and moderation calls |
| `GEMINI_COMMENTARY_TIMEOUT_MS` | Optional | `8000` | Dedicated timeout (ms) for async ball commentary |
| `GEMINI_COMMENTARY_MAX_CONCURRENT` | Optional | `3` | Max concurrent in-flight commentary requests |
| `SIM_AUTO_START` | Optional | `true` | Auto-runs the always-live `demo` ball simulator |
| `SIM_INTERVAL_MS` | Optional | `3000` | Delivery interval (ms); minimum `1000` |
| `VITE_API_URL` | Prod split | empty (same-origin) | Public API origin for `apps/web` build |
| `VITE_WS_URL` | Prod split | empty (same-origin) | Public WebSocket origin for `apps/web` build |

---

## 4. Railway Deployment Settings

Deploy both services from the **repository root** (required for npm workspaces and `@krikbuzz/shared`):

| Setting | API Service | Frontend Service |
| :--- | :--- | :--- |
| **Root Directory** | *(empty / `/`)* | *(empty / `/`)* |
| **Railway Config File** | `/railway.toml` *(default)* | `/apps/web/railway.toml` |
| **Build Command** | `npm run build:api` | `npm run build:web` |
| **Start Command** | `npm run start:api` *(same as `npm start`)* | `npm run start:web` *(or use `apps/web/Dockerfile` with Nginx)* |
| **Healthcheck Path** | `/api/health` | `/health` |

> **Frontend Hosting Note:** Both `npm run start:web` (`apps/web/server.mjs`) and `apps/web/Dockerfile` (Nginx) bind to `0.0.0.0:${PORT}`, serve `apps/web/dist`, expose `/health`, and fall back to `index.html` for all React Router routes. When using `apps/web/Dockerfile` in Docker Compose, `API_UPSTREAM=http://api:4000` enables reverse proxying; leave `API_UPSTREAM` empty on Railway.

### Required API Variables on Railway
- `NODE_ENV=production`
- `MONGODB_URI` *(MongoDB Atlas URI with database name, e.g. `/krikbuzz_live`; allow `0.0.0.0/0` in Atlas Network Access for Railway outbound IPs)*
- `JWT_ACCESS_SECRET` *(distinct random secret, >= 32 chars)*
- `JWT_REFRESH_SECRET` *(distinct random secret, >= 32 chars)*
- `CLIENT_ORIGIN` *(exact frontend origin, e.g. `https://your-frontend.up.railway.app` — no trailing slash required)*
- `TRUST_PROXY=true`
- `COOKIE_SECURE=true`
- `COOKIE_SAME_SITE=none` *(required when frontend & API run on separate `*.up.railway.app` subdomains)*

### Optional API Variables on Railway
- `REDIS_URL` *(leave empty/unset if not attaching Railway Redis; API runs cleanly in single-instance mode)*
- `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_TIMEOUT_MS=8000`, `GEMINI_COMMENTARY_TIMEOUT_MS=8000`, `GEMINI_COMMENTARY_MAX_CONCURRENT=3`
- `SIM_AUTO_START=true`, `SIM_INTERVAL_MS=3000`, `DEMO_MATCH_ID=demo`

### Frontend Build Variables on Railway
- `VITE_API_URL=https://your-api.up.railway.app`
- `VITE_WS_URL=https://your-api.up.railway.app`

---

## 5. Production Notes

1. **Atomic Ball Sequence Numbers:** `reserveNextBallSeq()` uses MongoDB's atomic `findOneAndUpdate({ _id, status: { $in: ['LIVE', 'UPCOMING'] } }, { $inc: { lastSeq: 1 } })` backed by a unique compound index `{ matchId: 1, cycleNumber: 1, seq: 1 }` on `Ball`.
2. **One Prediction per User/Match/Innings/Over:** Enforced by the unique compound index `{ userId: 1, matchId: 1, cycleNumber: 1, inningsNumber: 1, targetOverNumber: 1 }` on `Prediction`.
3. **Health Probes:** `GET /api/health` (liveness) and `GET /api/ready` (checks MongoDB `ping` + Redis `PING`).
4. **Testing Commands:**
   ```bash
   npm run build:shared
   npm run build:api
   npm run test -w @krikbuzz/api
   ```
