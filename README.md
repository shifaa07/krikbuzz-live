# Krikbuzz Live

Full-stack real-time cricket broadcast match centre inspired by cinematic night-stadium TV graphics.

---

## Architecture Overview

```text
React + Vite + TypeScript (apps/web)
   ├── REST API  ──► Express + TypeScript (apps/api)
   │                    ├── MongoDB Atlas + Mongoose (primary database)
   │                    ├── JWT Auth + Rotating HttpOnly Refresh Cookies + bcrypt
   │                    ├── Atomic Ball Simulator (every 3s, $inc + lease lock)
   │                    ├── Prediction Lock & Idempotent Settlement Engine
   │                    ├── Chat Rate Limiter (5 msgs / 10s) + Moderation
   │                    ├── Gemini AI Service (commentary, moderation, Ask Match)
   │                    └── Optional Redis (Pub/Sub, Socket.IO adapter, cache, limits)
   └── WebSocket ──► Raw /ws?matchId=demo&since=<seq> (+ Socket.IO /socket.io)
```

- **Monorepo:** npm workspaces (`packages/shared`, `apps/api`, `apps/web`).
- **Shared Contracts:** `packages/shared` holds all DTOs, Zod validation schemas, and cricket math helpers.

---

## Technology Stack

- **Frontend:** React 19, Vite 6, TypeScript, Tailwind CSS v4, shadcn/ui (Radix), TanStack Query, Zustand, Lucide Icons
- **Backend:** Node.js, Express, TypeScript, `ws` raw WebSockets, Socket.IO, Zod, Helmet, Pino
- **Database:** MongoDB Atlas + Mongoose
- **Auth & Security:** JWT access tokens (in-memory), rotating `HttpOnly` refresh cookies, `bcrypt` (cost 12), `FAN`/`ADMIN` RBAC, CSWSH Origin validation on `/ws`, rate limiting
- **AI:** Google Gemini API (`@google/genai`, server-side only, graceful deterministic fallbacks)
- **Scaling (Optional):** Redis (`ioredis`, `@socket.io/redis-adapter`, Pub/Sub fan-out, sliding-window limits)

---

## Installation

```bash
npm install
npm run build:shared
```

*(On Windows PowerShell with restricted script policies, use `npm.cmd`.)*

---

## Environment Variables (`apps/api/.env`)

Copy `.env.example` to `apps/api/.env` and fill in your values. Never commit `.env` files.

| Variable | Example | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | `development`, `production`, or `test` |
| `PORT` | `4000` | Backend HTTP + WebSocket port |
| `HOST` | `0.0.0.0` | Bind interface |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Comma-separated allowed CORS & `/ws` origins |
| `TRUST_PROXY` | `false` | Set `true` behind reverse proxies / load balancers |
| `MONGODB_URI` | `mongodb+srv://USER:PASS@HOST/krikbuzz_live?retryWrites=true&w=majority` | **Required.** MongoDB / Atlas connection string |
| `REDIS_URL` | `redis://localhost:6379` | Optional. Falls back cleanly to single-instance mode |
| `JWT_ACCESS_SECRET` | *(32+ random chars)* | **Required in production** (must differ from refresh secret) |
| `JWT_REFRESH_SECRET` | *(32+ random chars)* | **Required in production** |
| `JWT_ACCESS_TTL` | `15m` | Access token lifetime |
| `JWT_REFRESH_TTL` | `7d` | Refresh cookie lifetime |
| `COOKIE_SECURE` | `false` | Set `true` in production HTTPS |
| `DEMO_MATCH_ID` | `demo` | Always-live demo match ID |
| `SIM_AUTO_START` | `true` | Automatically start the ball simulator on boot |
| `SIM_INTERVAL_MS` | `3000` | Delivery interval in milliseconds (min `1000`) |
| `GEMINI_API_KEY` | *(optional server key)* | Enables live Gemini commentary, moderation & Ask Match |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Configurable Gemini model |
| `GEMINI_TIMEOUT_MS` | `3500` | Timeout before safe fallback triggers |

---

## Running Locally

### 1. Seed MongoDB Atlas (idempotent, no fake users/predictions/chat/balls)

```bash
npm run db:seed
```

### 2. Start Backend and Frontend

```bash
# Terminal 1 — API + Simulator + /ws (port 4000)
npm run dev:api

# Terminal 2 — React + Vite (port 5173, proxies /api and /ws to port 4000)
npm run dev:web
```

Open `http://localhost:5173`.

---

## Demo Match & Simulator

- Match ID **`demo`** is an always-live T20 (`INDIA vs AUSTRALIA` at M. Chinnaswamy Stadium, Bengaluru).
- Generates one delivery every **3 seconds** (configurable via `SIM_INTERVAL_MS`).
- Reserves strictly increasing sequence numbers (`seq`) atomically via MongoDB `$inc` on `Match.lastSeq` backed by a unique compound index `{ matchId, cycleNumber, seq }` on `Ball`.
- Uses a Redis leader lock when available, or an atomic MongoDB lease lock (`SimulatorLockModel`) when Redis is absent, preventing duplicate deliveries across instances.
- Restarts reconcile `lastSeq` from the highest persisted ball and resume seamlessly without resetting scores or sequence numbers.

---

## API Endpoints

For full request/response contracts, error codes, rate limits, and WebSocket payload details, see [docs/API.md](./docs/API.md).

All responses follow `{ ok: true, data }` or `{ ok: false, error: { code, message, details? } }`.

### Health
- `GET /api/health` — liveness probe
- `GET /api/ready` — MongoDB & Redis readiness probe

### Auth
- `POST /api/auth/register` — signup (`FAN` role)
- `POST /api/auth/login` — login + HttpOnly refresh cookie
- `POST /api/auth/refresh` — rotate refresh token cookie
- `POST /api/auth/logout` — revoke token & clear cookie
- `GET /api/auth/me` — `[Auth]` current user profile

### Matches, Scorecards & Replay
- `GET /api/matches` — list matches
- `GET /api/matches/:matchId` — authoritative live snapshot
- `GET /api/matches/:matchId/scorecard` — full batting, bowling, extras & fall of wickets
- `GET /api/matches/:matchId/balls?since=0&limit=50` — replay ball history (`fromSeq` also supported)
- `GET /api/matches/:matchId/commentary?limit=30` — reverse-chronological commentary feed

### Predictions & Leaderboard
- `GET /api/matches/:matchId/predictions/active` — current open over window (`0-5`, `6-10`, `11+`)
- `POST /api/matches/:matchId/predictions` — `[Auth]` submit pick (`409 DUPLICATE_PREDICTION` / `409 OVER_LOCKED`)
- `GET /api/matches/:matchId/predictions/me` — `[Auth]` user's prediction history
- `GET /api/matches/:matchId/leaderboard?limit=25` — MongoDB aggregation leaderboard (exact `10` pts, adjacent `3` pts, wrong `0` pts, tied ranks `1, 1, 3`)

### Fan Chat & Ask the Match
- `GET /api/matches/:matchId/chat?limit=50` — approved messages
- `POST /api/matches/:matchId/chat` — `[Auth]` sanitized, rate-limited (`5 / 10s` → `429`), AI-moderated (`422` rejected before save)
- `POST /api/matches/:matchId/ask` — `[Auth]` grounded Q&A from live MongoDB match data (refuses unsupported questions)
- `GET /api/matches/:matchId/ask/history` — `[Auth]` user's persisted Q&A history

### Admin (`ADMIN` role only)
- `GET /api/admin/overview` — system telemetry, AI stats, audit logs
- `POST /api/admin/matches/:matchId/simulate` — `STEP`, `BURST`, `START`, `PAUSE`, `SET_INTERVAL`, `RESET`
- `GET /api/admin/matches/:matchId/moderation` — flagged/blocked queue
- `PATCH /api/admin/chat/:messageId` — `APPROVE`, `DELETE`, `MUTE_USER`
- `GET /api/admin/audit-logs` — recent admin actions

---

## WebSocket Endpoint & Events

Connect to:

```text
ws://localhost:4000/ws?matchId=demo&since=<lastSeq>
```

On reconnect, the server replays all stored balls with `seq > since` in ascending order, buffers concurrent live balls during replay, deduplicates by `seq`, and switches seamlessly to live streaming.

| Event `type` | Purpose |
| :--- | :--- |
| `ball` | Live or replayed delivery with `seq`, complete ball data, and updated score/overs/run rate |
| `ball_commentary` | Asynchronously generated commentary line for a stored ball |
| `prediction_locked` | Emitted when an over starts and predictions lock |
| `prediction_settled` | Emitted when an over completes with actual runs and bucket |
| `points_awarded` | Points awarded summary for settled predictions |
| `leaderboard_update` | Updated top match rankings |
| `chat_message` | Approved live fan chat message |
| `chat_deleted` | Admin moderation message removal |

*(Socket.IO remains available on `/socket.io`.)*

---

## Testing & Build Commands

```bash
npm run build                        # Build shared + api + web
npm run typecheck -w @krikbuzz/web   # Frontend TypeScript check
npm run test -w @krikbuzz/api        # Backend unit, model, WS, and REST contract tests
npm run test:e2e -w @krikbuzz/web    # Playwright E2E suite (requires Chromium)
```

---

## Deployment

See [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) for Docker Compose (`mongo:7`, `redis:7`, `api`, `web`) and cloud hosting instructions (MongoDB Atlas + Upstash Redis).

---

## Troubleshooting

- **MongoDB Atlas authentication error (`bad auth`):** Confirm `MONGODB_URI` in `apps/api/.env` has no surrounding `<` or `>` placeholder brackets around the password, specifies the database name (e.g. `/krikbuzz_live`), and URL-encodes special password characters (`@`, `:`, `/`, `#`).
- **Environment variables not loading:** Always start the backend via `npm run dev:api` so `dotenv/config` loads `apps/api/.env`.
- **Windows PowerShell script execution error:** Run `npm.cmd` and `npx.cmd` instead of `npm` and `npx`.
- **Gemini commentary timeouts or fallback responses:** Verify `GEMINI_API_KEY` is set in `apps/api/.env`, use a supported model (`GEMINI_MODEL="gemini-3.5-flash-lite"`), and tune `GEMINI_COMMENTARY_TIMEOUT_MS` (default `8000`) or `GEMINI_TIMEOUT_MS` (default `8000`).
- **API changes not visible after editing:** Rebuild shared/API packages (`npm run build:shared` when touching `packages/shared`) and restart the running API server process.

---

## Known Limitations
- **Gemini API key optional:** When `GEMINI_API_KEY` is omitted from `apps/api/.env`, commentary, stage-2 chat moderation, and Ask the Match run safe deterministic fallback logic (`source: "FALLBACK"`). Adding `GEMINI_API_KEY` enables live Gemini calls with no code changes.
- **Redis optional:** Single-instance deployments run cleanly using in-process Pub/Sub, bounded in-memory rate limiting, and MongoDB atomic lease locks. Add `REDIS_URL` before running multiple API replicas horizontally.
- **No seeded fake accounts:** `npm run db:seed` intentionally creates only teams, players, and the `demo` match. Register real users at `/register`.
- **Load capacity:** Controlled local concurrency benchmarks have been run; horizontal high-scale capacity (e.g., 100k concurrent fans) requires multi-instance load testing with Redis enabled.
