# Krikbuzz Live

**Krikbuzz Live** is a full-stack real-time cricket broadcast match centre inspired by cinematic night-stadium TV graphics. It pairs an always-live simulated T20 match (`INDIA vs AUSTRALIA`, match ID `demo`) with live scorecards, next-over run predictions, a competition leaderboard, AI-moderated fan chat, asynchronous ball-by-ball commentary, and a grounded **Ask the Match** Cricket AI assistant.

- **Live Production URL:** `https://krikbuzz-live-neon-nu.vercel.app`
- **Live Demo Match:** `https://krikbuzz-live-neon-nu.vercel.app/matches/demo`
- **GitHub Repository:** `https://github.com/shifaa07/krikbuzz-live`
- **Detailed Architecture:** [ARCHITECTURE.md](./ARCHITECTURE.md)
- **API Reference:** [docs/API.md](./docs/API.md)
- **Deployment Guide:** [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)

---

## Main Features

- **Broadcast Live Match Centre (`/matches/demo`):** Night-stadium backdrop with floodlight styling, blue/green team score panels, central `LIVE` / `CRR` / `REQ RR` hub, active batting & bowling tables, recent balls ticker, partnership, match info, full scorecard with fall of wickets, and ball-by-ball commentary.
- **Persistent Ball Simulator:** Generates deliveries every 3 seconds with realistic outcomes (dots, singles, doubles, boundaries, sixes, wides, no-balls, byes, leg-byes, wickets), atomic `$inc` sequence numbers (`seq`), and MongoDB lease locks to prevent duplicates across instances.
- **Real-Time Delivery & Replay:** Raw WebSocket endpoint `/ws?matchId=demo&since=<seq>` (plus Socket.IO `/socket.io`) with missed-ball replay and automatic `3.5–4s` HTTP polling fallback when running on stateless serverless hosting.
- **Over Predictions & Live Leaderboard (`/predictions`, `/leaderboard`):** Next-over run-bucket predictions (`0-5`, `6-10`, `11+`), one pick per user/match/cycle/innings/over enforced by a MongoDB unique index, automatic lock on over start, idempotent settlement (exact `10` pts, adjacent `3` pts, wrong `0` pts), and tied competition rankings (`1, 1, 3`).
- **Moderated Fan Chat (`/chat`):** Authenticated real-time chat with text sanitization, server-enforced rate limit (`5` messages / `10` seconds → `429`), two-stage pre-save moderation (local regex + Gemini structured JSON → `422`), and auto-mute after repeated strikes.
- **Ask the Match Cricket AI Assistant (`/ask`):** Authenticated Q&A backed by a 4-category classifier (`LIVE_MATCH`, `GENERAL_CRICKET`, `MATCH_AND_CRICKET`, `OUT_OF_SCOPE`), live MongoDB match fact sheets, citations, persisted per-user Ask history, and safe deterministic fallbacks.
- **Admin Dashboard (`/admin`):** `ADMIN`-only telemetry, simulator controls (`STEP`, `BURST`, `START`, `PAUSE`, `SET_INTERVAL`, `RESET`), moderation queue actions, and audit logs.
- **Responsive Design:** Mobile-first broadcast layouts verified across mobile, tablet, and desktop viewports.

---

## Feature Status

| Feature | Status | Notes |
| :--- | :--- | :--- |
| User auth (register, login, refresh rotation, logout, `/me`) | Completed | `bcrypt` cost 12, in-memory JWT access token, rotating `HttpOnly` `kb_refresh` cookie |
| Role-based authorization (`FAN` / `ADMIN`) | Completed | All `/api/admin/*` routes enforce `ADMIN` role (`403` otherwise) |
| Live Match Centre & Full Scorecard | Completed | Reads real MongoDB match, innings, batting, bowling, extras, and fall of wickets |
| Ball simulator (local / Docker / Railway stateful server) | Completed | Continuous `setTimeout` loop (`SIM_INTERVAL_MS`, default `3000ms`) with lease lock |
| Ball simulator (Vercel serverless deployment) | Partially Working | Advances on demand via lease-locked `maybeAdvanceDemoMatchServerless()` on match/ball GETs; pauses during completely idle periods |
| Raw WebSocket `/ws` & missed-ball replay (stateful server) | Completed | Tested locally with replay-to-live handoff and duplicate prevention |
| Persistent WebSocket `/ws` on Vercel production | Partially Working | `@vercel/express` is request/response serverless so the header badge shows `RECONNECTING`; UI seamlessly falls back to `3.5–4s` HTTP polling with real MongoDB updates |
| Next-over predictions, locking & idempotent settlement | Completed | Enforced via MongoDB compound unique index and single-settlement updates |
| Match leaderboard with tie handling | Completed | Standard competition ranking (`1, 1, 3`) persisted in `LeaderboardEntry` |
| Fan chat, `5 / 10s` rate limit & two-stage moderation | Completed | Rejected messages return `422` pre-save; `429` with `Retry-After` on burst |
| Automatic async ball commentary (Gemini + fallback) | Completed | Non-blocking, deduplicated per `ballId`, bounded concurrency (`3`) |
| Ask the Match Cricket AI Assistant | Completed | Supports live match, general cricket, combined, and out-of-scope refusal |
| Admin dashboard & simulation controls | Completed | Protected by `requireRole('ADMIN')`; audit logs recorded in MongoDB |
| Redis horizontal scaling (Pub/Sub, Socket.IO adapter, cache) | Completed (Optional) | Disabled cleanly when `REDIS_URL` is omitted; single-instance fallbacks active |
| Automated Playwright browser E2E suite | Partially Working | Spec exists (`npm run test:e2e -w @krikbuzz/web`), requires Chromium installation |
| High-scale load testing (e.g., 100k concurrent fans) | Not Implemented | Requires multi-instance load test environment with Redis enabled |

---

## Technology Stack

- **Frontend:** React 19, Vite 6, TypeScript, Tailwind CSS v4, shadcn/ui (Radix), TanStack Query, Zustand, React Router v7, Lucide Icons
- **Backend:** Node.js (`>=20`), Express 4, TypeScript, `ws` raw WebSockets, Socket.IO, Zod, Helmet, Pino
- **Database:** MongoDB Atlas + Mongoose (15 collections; see [ARCHITECTURE.md](./ARCHITECTURE.md#7-mongodb-data-model--relationships))
- **Auth & Security:** JWT access tokens (in-memory), rotating `HttpOnly` refresh cookies (`kb_refresh`), `bcrypt` (cost 12), RBAC, Origin-checked `/ws`, rate limiting
- **AI:** Google Gemini API (`@google/genai`, default model `gemini-3.5-flash-lite`, server-side only)
- **Scaling (Optional):** Redis (`ioredis`, `@socket.io/redis-adapter`)

---

## Architecture Overview

```text
React + Vite + TypeScript (apps/web)
   ├── REST API (/api/*) ──► Express + TypeScript (apps/api)
   │                            ├── MongoDB Atlas + Mongoose (15 collections)
   │                            ├── JWT Auth + Rotating HttpOnly Cookies + bcrypt
   │                            ├── Atomic Ball Simulator (stateful loop / serverless tick)
   │                            ├── Prediction Lock & Idempotent Settlement Engine
   │                            ├── Chat Rate Limiter (5 / 10s) + Two-Stage Moderation
   │                            ├── Gemini AI Service (commentary, moderation, Ask Match)
   │                            └── Optional Redis (Pub/Sub, Socket.IO adapter, cache)
   └── Real-Time ───────────► Raw /ws?matchId=demo&since=<seq> (+ Socket.IO /socket.io)
                              (falls back to 3.5–4s HTTP polling on Vercel serverless)
```

- **Monorepo:** npm workspaces (`packages/shared`, `apps/api`, `apps/web`).
- **Shared Contracts:** `packages/shared` compiles DTOs, Zod schemas, `SOCKET_EVENTS`, and cricket math helpers before `api` and `web`.
- For full Mermaid diagrams, data flows, MongoDB ER schema, indexes, and trade-offs, see **[ARCHITECTURE.md](./ARCHITECTURE.md)**.

---

## Prerequisites

- **Node.js** `>= 20.0.0` (verified on Node `v24.11.1`)
- **npm** `>= 10` *(on Windows PowerShell with restricted script policies, use `npm.cmd` and `npx.cmd`)*
- **MongoDB** — MongoDB Atlas cluster (recommended) or local MongoDB instance (`>= 6`)
- **Optional:** Google Gemini API key (`GEMINI_API_KEY`) for live AI commentary, moderation, and Q&A
- **Optional:** Redis instance (`REDIS_URL`) for multi-instance Socket.IO scaling and shared rate limits

---

## Local Setup & Installation

### 1. Clone and install dependencies

```bash
git clone https://github.com/shifaa07/krikbuzz-live.git
cd krikbuzz-live
npm install
npm run build:shared
```

### 2. Configure MongoDB Atlas & Environment Variables

1. Create a free MongoDB Atlas cluster and database user.
2. Add your IP (or `0.0.0.0/0` for cloud hosting) under **Network Access**.
3. Copy `.env.example` to `apps/api/.env`:
   ```bash
   cp .env.example apps/api/.env
   ```
4. Set `MONGODB_URI` to your Atlas connection string with a database name (e.g., `/krikbuzz_live`), URL-encoding special characters in the password (`@`, `:`, `/`, `#`).
5. Never commit `apps/api/.env` or any file containing real credentials. `.gitignore` excludes `.env` and `.env.*` while keeping `.env.example` tracked.

### 3. Seed the Demo Match (Idempotent)

```bash
npm run db:seed
```

Creates indexes plus teams (`INDIA`, `AUSTRALIA`), 22 players, and match `demo` (innings 1). Re-running the seed script does **not** reset live match state or insert duplicate records.

### 4. Start Backend and Frontend

```bash
# Terminal 1 — Express API + Simulator + /ws (port 4000)
npm run dev:api

# Terminal 2 — React + Vite (port 5173, proxies /api and /ws to port 4000)
npm run dev:web
```

Open `http://localhost:5173` (redirects to `/matches/demo`).

---

## Environment Variables (`.env.example` Reference)

All backend variables live in `apps/api/.env` (or your hosting provider's secret store). **Never prefix backend secrets with `VITE_`.**

| Variable | Default / Example | Required | Description |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | `development` | Yes | `development`, `production`, or `test` |
| `PORT` | `4000` | No | Backend HTTP + WebSocket port |
| `HOST` | `0.0.0.0` | No | Bind network interface |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Yes (prod) | Comma-separated allowed CORS & `/ws` origins |
| `TRUST_PROXY` | `false` | Behind proxy | Set `true` behind Nginx, Vercel, Railway, or load balancers |
| `MONGODB_URI` | `mongodb://localhost:27017/krikbuzz_live` | **Yes** | MongoDB / Atlas URI (explicit value required in production) |
| `REDIS_URL` | `""` | Optional | Leave empty for single-instance mode without Redis |
| `JWT_ACCESS_SECRET` | *(placeholder in `.env.example`)* | **Yes (prod)** | Distinct random secret, `>= 32` characters |
| `JWT_REFRESH_SECRET` | *(placeholder in `.env.example`)* | **Yes (prod)** | Distinct random secret, `>= 32` characters |
| `JWT_ACCESS_TTL` | `15m` | No | Access token lifetime |
| `JWT_REFRESH_TTL` | `7d` | No | Refresh cookie lifetime (`m`, `h`, or `d` suffix) |
| `COOKIE_SECURE` | `false` | Yes (HTTPS) | Set `true` when serving over HTTPS |
| `COOKIE_SAME_SITE` | `lax` | No | `lax`, `strict`, or `none` (separate domains require `none` + `COOKIE_SECURE=true`) |
| `DEMO_MATCH_ID` | `demo` | No | Always-live demo match ID |
| `SIM_AUTO_START` | `true` | No | Automatically start the stateful ball simulator on server boot |
| `SIM_INTERVAL_MS` | `3000` | No | Delivery interval in milliseconds (`1000–30000`) |
| `SIM_INNINGS_BREAK_MS` | `10000` | No | Pause duration between innings 1 and 2 (`2000–120000`) |
| `SIM_INTERMISSION_MS` | `20000` | No | Pause duration before starting next demo cycle (`3000–300000`) |
| `GEMINI_API_KEY` | `""` | Optional | Server-only Google Gemini API key; omitted → safe fallbacks |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | No | Gemini model ID used for all AI features |
| `GEMINI_TIMEOUT_MS` | `8000` | No | Timeout (ms) for Ask the Match and chat moderation |
| `GEMINI_COMMENTARY_TIMEOUT_MS` | `8000` | No | Dedicated timeout (ms) for async ball commentary |
| `GEMINI_COMMENTARY_MAX_CONCURRENT` | `3` | No | Max concurrent in-flight commentary calls (`1–10`) |
| `VITE_API_URL` | `""` (prod) / `http://localhost:4000` (dev) | Optional | Public API base URL for `apps/web` (leave empty for same-origin Vercel/Vite proxy) |
| `VITE_WS_URL` | `""` (prod) / `http://localhost:4000` (dev) | Optional | Public WebSocket base URL for `apps/web` |

---

## Demo / Test Login Credentials

`npm run db:seed` intentionally **does not** create fake fan or admin accounts and no default passwords exist in this repository.

- **To test fan features** (Predictions, Fan Chat, Ask the Match): register a real account at **`/register`** (or `POST /api/auth/register`).
- **To test `/admin`:** register a user normally, then promote that specific user document in MongoDB Atlas by setting `role: "ADMIN"` on their record in the `users` collection.

---

## AI Usage Log (Google Gemini)

All AI requests run exclusively inside `apps/api/src/modules/ai/gemini.service.ts` using `@google/genai` and `GEMINI_MODEL` (default `gemini-3.5-flash-lite`). The API key is never sent to or bundled inside `apps/web`.

| Feature | How Gemini Is Used | Timeout / Controls | Fallback When Unavailable |
| :--- | :--- | :--- | :--- |
| **Automatic Ball Commentary** | Generates 1–2 punchy broadcast sentences per stored `Ball` asynchronously so live delivery is never delayed | `GEMINI_COMMENTARY_TIMEOUT_MS` (`8000ms`), max `3` concurrent, deduplicated per `ballId` | Deterministic template commentary (`buildFallbackCommentary`, tagged `source: "FALLBACK"`) |
| **Fan Chat Moderation (Stage 2)** | Structured-JSON classifier (`ALLOW` / `FLAG` / `BLOCK`) wrapped in `<msg>` delimiter tags after local regex blocklist (`runFastModeration`) | `min(GEMINI_TIMEOUT_MS, 2500)` ms; `BLOCK`/`FLAG` return `422` pre-save | Clean Stage-1 messages fail open to `APPROVED` |
| **Ask the Match Cricket AI** | Classifies questions (`LIVE_MATCH`, `GENERAL_CRICKET`, `MATCH_AND_CRICKET`, `OUT_OF_SCOPE`), answers live queries strictly from the MongoDB match fact sheet, answers general cricket questions from cricket knowledge, and refuses non-cricket topics | `GEMINI_TIMEOUT_MS` (`8000ms`), `5 req / 60s` rate limit, persisted in `AskAiLog` with `source` & `latencyMs` | Built-in cricket glossary (`GENERAL_CRICKET_KNOWLEDGE`) + deterministic MongoDB fact-sheet responder (`answerLiveMatchFallback`) |

---

## Testing & Build Commands

```bash
npm run test -w @krikbuzz/api        # Backend unit, model, middleware, WS & REST contract tests
npm run typecheck -w @krikbuzz/web   # Frontend TypeScript check
npm run build                        # Full monorepo production build (shared + api + web)
npm run test:e2e -w @krikbuzz/web    # Playwright E2E suite (requires Chromium)
```

### Latest Verified Test & Build Results (2026-12-27)

| Command | Result | Details |
| :--- | :--- | :--- |
| `npm.cmd run test -w @krikbuzz/api` | **PASS** | `7/7` test files, `43/43` tests passed in `17.93s` (`cricket-engine`: 7, `middleware`: 8, `mongo-models`: 5, `ws-realtime`: 5, `chat-and-generator`: 6, `predictions-ai`: 6, `api-endpoints`: 6) |
| `npm.cmd run typecheck -w @krikbuzz/web` | **PASS** | `0` TypeScript errors |
| `npm.cmd run build` | **PASS** | `@krikbuzz/shared`, `@krikbuzz/api`, and `@krikbuzz/web` built cleanly (`dist/assets/index-BucRnVKp.js`, `448.30 kB`) |

---

## Production Deployment

### Vercel Services (Current Production)
- **Live URL:** `https://krikbuzz-live-neon-nu.vercel.app`
- Configured in root [vercel.json](./vercel.json) with two services:
  - **`api`:** `root: "apps/api"`, `framework: "express"`, `entrypoint: "src/app.ts"` (handles `/api/*`)
  - **`web`:** `root: "apps/web"`, `framework: "vite"`, `outputDirectory: "dist"` with `services.web.rewrites` sending `/(.*)` → `/index.html` for direct SPA navigation
- **Production env vars on Vercel:** `NODE_ENV=production`, `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CLIENT_ORIGIN`, `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=lax`, and optional `GEMINI_API_KEY` / `GEMINI_MODEL`.

### Alternative Persistent Hosting (Docker / Railway)
Docker Compose (`docker-compose.yml`), `railway.toml`, `apps/web/railway.toml`, and `apps/web/server.mjs` remain available for running persistent `src/server.ts` with native `/ws` WebSockets and continuous 3-second ticking. See [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) for details.

---

## API Overview

See [docs/API.md](./docs/API.md) for full request/response contracts, error codes, and WebSocket event payloads.

- **Health:** `GET /api/health`, `GET /api/ready`
- **Auth:** `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Matches & Replay:** `GET /api/matches`, `GET /api/matches/:matchId`, `GET /api/matches/:matchId/scorecard`, `GET /api/matches/:matchId/balls`, `GET /api/matches/:matchId/commentary`
- **Predictions & Leaderboard:** `GET /api/matches/:matchId/predictions/active`, `POST /api/matches/:matchId/predictions`, `GET /api/matches/:matchId/predictions/me`, `GET /api/matches/:matchId/leaderboard`
- **Chat & Ask AI:** `GET /api/matches/:matchId/chat`, `POST /api/matches/:matchId/chat`, `POST /api/matches/:matchId/ask`, `GET /api/matches/:matchId/ask/history`
- **Admin (`ADMIN` role):** `GET /api/admin/overview`, `POST /api/admin/matches/:matchId/simulate`, `GET /api/admin/matches/:matchId/moderation`, `PATCH /api/admin/chat/:messageId`, `GET /api/admin/audit-logs`

---

## Troubleshooting

- **MongoDB Atlas `bad auth`:** Verify `MONGODB_URI` has no surrounding `<` or `>` brackets, includes the database name (e.g., `/krikbuzz_live`), and URL-encodes special password characters (`@`, `:`, `/`, `#`).
- **Env vars not loading locally:** Start the backend via `npm run dev:api` so `dotenv/config` reads `apps/api/.env`.
- **Windows PowerShell script policy errors:** Use `npm.cmd` and `npx.cmd`.
- **Gemini responses showing `source: "FALLBACK"`:** Confirm `GEMINI_API_KEY` is configured on the server, `GEMINI_MODEL` is set to `gemini-3.5-flash-lite`, and tune `GEMINI_COMMENTARY_TIMEOUT_MS` / `GEMINI_TIMEOUT_MS`.
- **WebSocket badge shows `RECONNECTING` on Vercel:** Expected on `@vercel/express` serverless hosting; live score updates automatically continue via `3.5–4s` HTTP polling and demand-driven ball simulation. Run `npm run dev:api` (or a persistent host) for continuous `/ws` streaming.
