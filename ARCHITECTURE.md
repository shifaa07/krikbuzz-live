# Krikbuzz Live — System Architecture

> This document reflects the **actual current implementation** in `shifaa07/krikbuzz-live` across `packages/shared`, `apps/api`, and `apps/web`.

---

## 1. Overall System Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend (apps/web — React 19 + Vite + TS)"]
        UI["Broadcast Scoreboard & Pages\n(/matches/demo, /predictions, /leaderboard,\n/chat, /ask, /login, /register, /admin)"]
        State["TanStack Query + Zustand\n(match.store, auth.store)"]
        RTClient["Raw WebSocket Client\n(/ws?matchId=demo&since=seq)\n+ 3.5s HTTP Polling Fallback"]
    end

    subgraph Edge["Vercel Services Routing (vercel.json)"]
        WebSvc["web service\n(static Vite dist + SPA rewrite)"]
        ApiSvc["api service\n(@vercel/express → src/app.ts)"]
    end

    subgraph Backend["Backend (apps/api — Express + TypeScript)"]
        REST["REST API\n(/api/health, /api/ready, /api/auth,\n/api/matches, /api/admin)"]
        Auth["Auth & RBAC\n(bcrypt cost 12, JWT, rotating kb_refresh)"]
        Engine["Cricket Engine & Ball Generator\n(engine.ts, ball-generator.ts)"]
        Sim["Simulator & Serverless Tick\n(simulator.service.ts +\nmaybeAdvanceDemoMatchServerless)"]
        Pred["Prediction Lock & Idempotent\nSettlement Engine"]
        Chat["Fan Chat Service\n(sanitize, 5/10s limit, pre-save mod)"]
        AI["Gemini AI Service\n(gemini-3.5-flash-lite + fallbacks)"]
        WS["Persistent Server Only (src/server.ts):\nRaw /ws + Socket.IO /socket.io\n+ Pub/Sub Fan-out"]
    end

    subgraph Data["Persistence & Optional Scaling"]
        Mongo["MongoDB Atlas\n(Mongoose — 15 collections)"]
        Redis["Optional Redis\n(Pub/Sub, Socket.IO adapter,\ncache, rate limits, leader lock)"]
    end

    subgraph External["External API"]
        Gemini["Google Gemini API\n(@google/genai — server-only)"]
    end

    UI --> State
    State -->|"HTTPS /api/*"| Edge
    RTClient -.->|"/ws (stateful mode)"| WS
    Edge -->|"/(.*)"| WebSvc
    Edge -->|"/api/(.*)"| ApiSvc
    ApiSvc --> REST
    REST --> Auth
    REST --> Engine
    REST --> Sim
    REST --> Pred
    REST --> Chat
    REST --> AI
    WS --> Engine
    WS --> Chat
    Sim --> Engine
    Sim --> Pred
    Sim -.->|"async, non-blocking"| AI
    Auth --> Mongo
    Engine --> Mongo
    Sim --> Mongo
    Pred --> Mongo
    Chat --> Mongo
    AI --> Mongo
    AI -->|"timeout-guarded HTTPS"| Gemini
    REST -.->|"when REDIS_URL set"| Redis
    WS -.->|"when REDIS_URL set"| Redis
```

### Workspace Layout (npm Workspaces)

| Package | Path | Responsibility |
| :--- | :--- | :--- |
| `@krikbuzz/shared` | `packages/shared` | Shared TypeScript DTOs, Zod validation schemas, `SOCKET_EVENTS` constants, cricket math helpers (`calcRunRate`, `formatOvers`, `bucketForOverRuns`, `OVER_RUNS_BUCKETS`). Built before `api` and `web`. |
| `@krikbuzz/api` | `apps/api` | Express REST API, Mongoose models, auth/RBAC, cricket engine, ball simulator, prediction settlement, chat moderation, Gemini AI service, raw `/ws`, and Socket.IO server. |
| `@krikbuzz/web` | `apps/web` | React 19 + Vite + Tailwind CSS v4 + shadcn/ui (Radix) broadcast-style frontend, React Router v7 routes, TanStack Query data fetching, Zustand stores, and `apps/web/server.mjs` static server for container/Railway hosting. |

---

## 2. Authentication & Authorization Flow

```mermaid
sequenceDiagram
    actor User
    participant Web as apps/web
    participant API as Express (/api/auth)
    participant DB as MongoDB (User, RefreshToken)

    User->>Web: Submit email/username + password
    Web->>API: POST /api/auth/register or /login
    API->>API: Auth rate limit (15 req / 15 min) + Zod validation
    API->>DB: Lookup user & verify bcrypt hash (cost 12)
    API->>DB: Store SHA-256 hash of 48-byte random refresh token\n(RefreshToken TTL index expiresAt)
    API-->>Web: 200/201 { accessToken, user } +\nSet-Cookie: kb_refresh (HttpOnly, Path=/api/auth, SameSite, Secure)
    Web->>Web: Keep accessToken in memory only

    Note over Web,API: Protected Requests
    Web->>API: Authorization: Bearer <accessToken>
    API->>API: requireAuth verifies JWT (type: "access")
    API->>API: requireRole("ADMIN") for /api/admin/*

    Note over Web,API: Token Rotation
    Web->>API: POST /api/auth/refresh (sends kb_refresh cookie)
    API->>DB: Match SHA-256 tokenHash, check revokedAt & expiresAt
    API->>DB: Revoke old token & insert new RefreshToken hash
    API-->>Web: Fresh accessToken + rotated kb_refresh cookie

    Note over Web,API: Logout
    Web->>API: POST /api/auth/logout
    API->>DB: Set revokedAt on RefreshToken
    API-->>Web: Clear kb_refresh cookie
```

- **Password hashing:** `bcrypt` with cost factor `12` (`BCRYPT_ROUNDS = 12`). `passwordHash` is stripped in `User` `toJSON`.
- **Secrets validation:** In `NODE_ENV=production`, `apps/api/src/config/env.ts` refuses to start unless `MONGODB_URI` is explicitly set and `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` are distinct strings of at least 32 characters.
- **RBAC roles:** `FAN` (default on signup) and `ADMIN` (required on all `/api/admin/*` routes, returning `403` otherwise).
- **Cookie policy:** `HttpOnly`, scoped to `/api/auth`, `SameSite` configurable via `COOKIE_SAME_SITE` (`lax` default; `none` forces `secure: true`).

---

## 3. Match Data & Live Update Flow

Krikbuzz Live supports **two runtime modes** over the exact same MongoDB data and cricket engine:

### A. Stateful Server Mode (`apps/api/src/server.ts`)
Used in local development (`npm run dev:api`), Docker Compose, and Railway:
1. `simulator.start()` schedules ticks every `SIM_INTERVAL_MS` (`3000ms` default).
2. Leader lock prevents duplicate deliveries across instances (Redis lock when `REDIS_URL` is configured, atomic MongoDB `SimulatorLockModel` lease otherwise).
3. `reserveNextBallSeq(matchId)` runs atomic `MatchModel.findOneAndUpdate({ _id, status: { $in: ['LIVE', 'UPCOMING'] } }, { $inc: { lastSeq: 1 } })`.
4. Ball is generated (`ball-generator.ts`), applied (`engine.ts`), persisted to `Ball` (unique `{ matchId, cycleNumber, seq }`), and `Innings` / `FallOfWicket` are updated.
5. Delivered event is published via `pubsub.ts` to both raw `/ws` and Socket.IO `/socket.io` clients.
6. Ball commentary runs **asynchronously** in the background (deduplicated via `commentaryInFlight` set and unique `Commentary.ballId` index) so ball delivery is never blocked.

### B. Vercel Serverless Mode (`apps/api/src/app.ts` default export)
Used on `https://krikbuzz-live-neon-nu.vercel.app`:
1. `vercel.json` compiles `apps/api/src/app.ts` via `@vercel/express`. `server.ts`'s `setTimeout` loop does **not** run in serverless invocations.
2. On `GET /api/matches/:matchId` and `GET /api/matches/:matchId/balls`, `maybeAdvanceDemoMatchServerless()` checks elapsed time since the latest `Ball.createdAt` for `DEMO_MATCH_ID` (`demo`).
3. If `elapsedMs >= simIntervalMs` (or `SIM_INNINGS_BREAK_MS` / `SIM_INTERMISSION_MS` for phase transitions), it calls `simulator.tick()`, `startSecondInnings()`, or `resetMatchCycle()`, protected by the same MongoDB `SimulatorLockModel` lease and atomic `$inc` sequence reservation.
4. On the frontend, when the raw `/ws` connection status is not `'live'`, `LiveMatchPage`, `PredictionsPage`, `LeaderboardPage`, and `ChatPage` automatically poll the REST endpoints every `3.5–4s`, merging `snapshot.recentBalls` into the live feed and commentary without duplicates.

```mermaid
flowchart LR
    Poll["Client GET /api/matches/demo\n(or /balls) every ~3.5s\nwhen /ws is not live"] --> Guard{"elapsedMs >=\nsimIntervalMs?"}
    Guard -->|No| Snap["Return live MongoDB snapshot"]
    Guard -->|Yes| Lock["Acquire atomic MongoDB\nSimulatorLock lease"]
    Lock -->|Busy| Snap
    Lock -->|Acquired| Seq["Atomic $inc Match.lastSeq"]
    Seq --> Persist["Persist Ball + update Innings\n+ lock/settle predictions"]
    Persist --> Snap
    Persist -.->|"non-blocking"| Comm["Gemini commentary\n(unique ballId)"]
```

---

## 4. Predictions & Leaderboard Flow

1. **Window:** `OVER_RUNS_BUCKET` predictions offer three buckets: `0-5`, `6-10`, and `11+`.
2. **Uniqueness:** One prediction per `(userId, matchId, cycleNumber, inningsNumber, targetOverNumber)` enforced by MongoDB unique index `unique_prediction_per_user_match_innings_over`. Duplicate submits return `409 DUPLICATE_PREDICTION`.
3. **Locking:** `lockPredictionsForOver()` transitions `PENDING` → `LOCKED` when the target over starts. Late submissions return `409 OVER_LOCKED`.
4. **Scoring (`evaluatePredictionChoice`):** Runs strictly from stored `Ball` records when the over completes:
   - **Exact bucket:** `10` points (`outcome: 'EXACT'`, `won: true`)
   - **Adjacent bucket** (`0-5 ↔ 6-10`, `6-10 ↔ 11+`): `3` points (`outcome: 'ADJACENT'`, `won: true`)
   - **Incorrect bucket** (`0-5 ↔ 11+`): `0` points (`outcome: 'INCORRECT'`, `won: false`)
5. **Idempotent Settlement:** `settlePredictionsForOver()` updates only unsettled predictions so repeated invocations never double-award points.
6. **Leaderboard:** Stored per `(userId, matchId)` in `LeaderboardEntry` and indexed on `{ matchId: 1, totalPoints: -1, correctCount: -1, updatedAt: 1 }`. Standard competition ranking handles ties (e.g., `1, 1, 3`). Also mirrored to Redis sorted sets when `REDIS_URL` is configured.

---

## 5. Fan Chat Architecture

1. **Auth & Mute Check:** `POST /api/matches/:matchId/chat` requires a valid JWT. Active mutes return `403 USER_MUTED` (expired mutes auto-clear).
2. **Sanitization:** `sanitizeChatText()` strips ASCII control characters, collapses repeated whitespace, trims, and enforces `1–280` characters (`422 INVALID_MESSAGE` otherwise).
3. **Rate Limiting:** Enforced server-side via `checkRateLimit('chat_10s:<userId>', 5, 10)` — maximum **5 messages per 10 seconds per user**, returning `429 RATE_LIMITED` with `Retry-After`.
4. **Two-Stage Pre-Save Moderation:**
   - **Stage 1 (`runFastModeration`):** Local regex checks for slurs, threats, spam scams, repeated-character floods, and `>= 2` external links.
   - **Stage 2 (`moderateChatMessage`):** Gemini structured-JSON classification (`ALLOW` / `FLAG` / `BLOCK`) wrapped in `<msg>` delimiter tags to mitigate prompt injection, timeout-capped at `min(GEMINI_TIMEOUT_MS, 2500)` ms. Fails open cleanly if Gemini is unreachable after passing Stage 1.
5. **Rejection & Auto-Mute:** `BLOCKED`/`FLAGGED` messages are **not saved or broadcast** and return HTTP `422`. Reaching `3` moderation strikes in `300s` auto-mutes the user for `5` minutes.
6. **Persistence & Broadcast:** Only `APPROVED` messages are inserted into `ChatMessage` and broadcast via Socket.IO / `pubsub.ts` (`chat_message`). Admin review queue actions (`APPROVE`, `DELETE`, `MUTE_USER`) are logged in `SimulationAuditLog`.

---

## 6. Gemini AI Integration (`apps/api/src/modules/ai/gemini.service.ts`)

Uses `@google/genai` strictly server-side with `GEMINI_API_KEY` (never exposed to `apps/web`). Default model: `gemini-3.5-flash-lite` (configurable via `GEMINI_MODEL`).

| Use Case | Trigger | Timeout | Fallback | Guardrails |
| :--- | :--- | :--- | :--- | :--- |
| **Ball Commentary** (`generateBallCommentary`) | Asynchronous after each persisted `Ball` | `GEMINI_COMMENTARY_TIMEOUT_MS` (default `8000ms`) | Deterministic broadcast line (`buildFallbackCommentary`, `source: "FALLBACK"`) | Non-blocking; bounded concurrency (`GEMINI_COMMENTARY_MAX_CONCURRENT`, default `3`); in-flight Set + unique `Commentary.ballId` prevent duplicates |
| **Chat Moderation** (`moderateChatMessage`) | Synchronous before persisting chat | `min(GEMINI_TIMEOUT_MS, 2500)` ms | Clean Stage-1 messages fail open to `APPROVED` | `<msg>` tag delimiting + structured JSON schema (`ALLOW`/`FLAG`/`BLOCK`); Stage-1 blocklist always runs first |
| **Ask the Match** (`askGroundedMatchAssistant`) | Authenticated `POST /api/matches/:matchId/ask` | `GEMINI_TIMEOUT_MS` (default `8000ms`) | Built-in `GENERAL_CRICKET_KNOWLEDGE` + `answerLiveMatchFallback()` | Rate-limited `5 req / 60s`; 4-category classifier (`LIVE_MATCH`, `GENERAL_CRICKET`, `MATCH_AND_CRICKET`, `OUT_OF_SCOPE`); live facts grounded strictly in MongoDB fact sheet; `AskAiLog` stores question, answer, category, citations, `groundedBallSeq`, `source`, and `latencyMs` |

Telemetry (configured flag, model, timeouts, `lastLatencyMs`, `lastErrorAt`, succeeded/failed counts) is exposed only to admins on `GET /api/admin/overview` — the API key itself is never returned or logged.

---

## 7. MongoDB Data Model & Relationships

All 15 Mongoose models use UUID string `_id`s (except `Match._id`, which supports stable slugs such as `"demo"`, and `SimulatorLock._id`, which uses `"lock:sim:<matchId>"`).

```mermaid
erDiagram
    TEAM ||--o{ PLAYER : "has squad"
    TEAM ||--o{ MATCH : "teamA / teamB / tossWinner"
    MATCH ||--o{ INNINGS : "cycleNumber + inningsNumber"
    MATCH ||--o{ BALL : "cycleNumber + seq"
    INNINGS ||--o{ BALL : "contains deliveries"
    BALL ||--o| COMMENTARY : "unique ballId"
    BALL ||--o| FALL_OF_WICKET : "unique ballId"
    INNINGS ||--o{ FALL_OF_WICKET : "wicketNumber"
    PLAYER ||--o{ BALL : "batter / nonStriker / bowler"
    USER ||--o{ REFRESH_TOKEN : "sessions"
    USER ||--o{ PREDICTION : "submits"
    MATCH ||--o{ PREDICTION : "for over"
    USER ||--o{ LEADERBOARD_ENTRY : "ranks"
    MATCH ||--o{ LEADERBOARD_ENTRY : "per match"
    USER ||--o{ CHAT_MESSAGE : "sends"
    MATCH ||--o{ CHAT_MESSAGE : "room"
    USER ||--o{ ASK_AI_LOG : "asks"
    MATCH ||--o{ ASK_AI_LOG : "grounded on"
    USER ||--o{ SIMULATION_AUDIT_LOG : "actor"
    MATCH ||--o{ SIMULATION_AUDIT_LOG : "audited"
```

### Important Indexes & Constraints

| Collection / Model | Index Definition | Purpose |
| :--- | :--- | :--- |
| `User` | `{ email: 1 }` unique, `{ username: 1 }` unique, `{ role: 1 }` | Unique identity & fast role filtering |
| `RefreshToken` | `{ tokenHash: 1 }` unique, `{ userId: 1, revokedAt: 1 }`, `{ expiresAt: 1 }` TTL (`expireAfterSeconds: 0`) | Single-use rotation & automatic expiry cleanup |
| `Team` | `{ code: 1 }` unique | Unique team codes (`IND`, `AUS`) |
| `Player` | `{ teamId: 1, fullName: 1 }` unique, `{ teamId: 1, battingOrder: 1 }` | Idempotent roster seeding & batting order lookup |
| `Match` | `{ slug: 1 }` unique, `{ status: 1 }`, `{ createdAt: 1 }` | Stable lookup & active match queries |
| `Innings` | `{ matchId: 1, cycleNumber: 1, inningsNumber: 1 }` unique, `{ matchId: 1, cycleNumber: 1 }` | One document per innings per cycle |
| `Ball` | `{ matchId: 1, cycleNumber: 1, seq: 1 }` unique, `{ matchId: 1, cycleNumber: 1, overNumber: 1 }`, `{ inningsId: 1, seq: 1 }` | Gapless unique sequence numbers, over aggregation, fast replay |
| `Commentary` | `{ ballId: 1 }` unique | At most one commentary line per delivery |
| `FallOfWicket` | `{ ballId: 1 }` unique, `{ inningsId: 1, wicketNumber: 1 }` unique | Prevents duplicate wicket entries |
| `Prediction` | `{ userId: 1, matchId: 1, cycleNumber: 1, inningsNumber: 1, targetOverNumber: 1 }` unique (`unique_prediction_per_user_match_innings_over`), `{ matchId: 1, cycleNumber: 1, inningsNumber: 1, targetOverNumber: 1, status: 1 }`, `{ userId: 1, matchId: 1, createdAt: -1 }` | Strictly one pick per user/match/cycle/innings/over & fast settlement |
| `LeaderboardEntry` | `{ userId: 1, matchId: 1 }` unique, `{ matchId: 1, totalPoints: -1, correctCount: -1, updatedAt: 1 }` | Idempotent user score row & fast sorted rankings |
| `ChatMessage` | `{ matchId: 1, moderationStatus: 1, createdAt: -1 }`, `{ userId: 1, moderationStatus: 1, createdAt: -1 }` | Approved message pagination & moderation history |
| `AskAiLog` | `{ matchId: 1, userId: 1, createdAt: -1 }` | User's recent Ask history (limit 15) |
| `SimulationAuditLog` | `{ matchId: 1, createdAt: -1 }` | Chronological admin/simulator audit trail |
| `SimulatorLock` | `{ expiresAt: 1 }` TTL (`expireAfterSeconds: 0`) | Auto-expires abandoned distributed simulator leases |

---

## 8. API & WebSocket Architecture

### REST API Envelope & Prefix Groups
Every REST response uses `{ ok: true, data }` or `{ ok: false, error: { code, message, details? } }`. See [docs/API.md](./docs/API.md) for full query/body schemas.

- **Health:** `GET /api/health`, `GET /api/ready`
- **Auth (`/api/auth`):** `POST /register`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /me`
- **Matches (`/api/matches`):** `GET /`, `GET /:matchId`, `GET /:matchId/scorecard`, `GET /:matchId/balls`, `GET /:matchId/commentary`
- **Predictions & Leaderboard:** `GET /:matchId/predictions/active`, `POST /:matchId/predictions`, `GET /:matchId/predictions/me`, `GET /:matchId/leaderboard`
- **Chat & Ask AI:** `GET /:matchId/chat`, `POST /:matchId/chat`, `POST /:matchId/ask`, `GET /:matchId/ask/history`
- **Admin (`/api/admin`, `ADMIN` role):** `GET /overview`, `POST /matches/:matchId/simulate`, `GET /matches/:matchId/moderation`, `PATCH /chat/:messageId`, `GET /audit-logs`

### Rate Limits
- Global `/api`: `180 req / 60s`
- Auth (`/register`, `/login`): `15 req / 15 min`
- Predictions (`POST`): `12 req / 60s`
- Fan Chat (`POST`): `5 msgs / 10s` per user
- Ask the Match (`POST`): `5 req / 60s` per user

### Real-Time Protocols (Stateful Server Mode)
- **Raw WebSocket (`/ws?matchId=demo&since=<seq>`):**
  - Enforces Origin check against `allowedOrigins` (CSWSH protection, rejects untrusted origins with `403`).
  - Validates `matchId` against `/^[a-zA-Z0-9_-]{1,64}$/` (`1008` close on invalid ID).
  - Replays missed balls with `seq > since` in ascending order while buffering concurrent live deliveries to prevent gaps or duplicates.
  - Event `type`s: `ball`, `ball_commentary`, `prediction_locked`, `prediction_settled`, `points_awarded`, `leaderboard_update`, `chat_message`, `chat_deleted`.
- **Socket.IO (`/socket.io`):**
  - Optional JWT handshake auth (guests receive read-only live match updates).
  - Rooms: `match:<matchId>`, `user:<userId>`, `admin:matches`.
  - Optional `@socket.io/redis-adapter` for horizontal multi-instance fan-out.

---

## 9. Vercel Services Deployment Architecture

Configured in root [vercel.json](./vercel.json):

```mermaid
flowchart LR
    Browser["User Browser\n(https://krikbuzz-live-neon-nu.vercel.app)"] --> Router["Vercel Services Router"]
    Router -->|"/api/(.*)"| ApiSvc["api service\nroot: apps/api\nframework: express\nentrypoint: src/app.ts"]
    Router -->|"/ws & /socket.io/(.*)"| ApiSvc
    Router -->|"/(.*)"| WebSvc["web service\nroot: apps/web\nframework: vite\noutputDirectory: dist\nrewrites: /(.*) → /index.html"]
    ApiSvc --> Atlas["MongoDB Atlas\n(MONGODB_URI)"]
    ApiSvc --> Gemini["Google Gemini API\n(GEMINI_API_KEY)"]
```

- **Same-origin API routing:** `apps/web` leaves `VITE_API_URL` empty in production so API calls hit `/api/*` on the same Vercel domain (no cross-site cookie issues).
- **CORS:** `apps/api/src/app.ts` allows `CLIENT_ORIGIN` entries **plus** exact same-origin requests matching `https://${req.headers.host}` / `http://${req.headers.host}` (supporting Vercel preview URLs without opening wildcard CORS).
- **SPA direct navigation:** Putting `{ "source": "/(.*)", "destination": "/index.html" }` inside `services.web.rewrites` (rather than top-level) ensures `/matches/demo`, `/predictions`, `/chat`, `/ask`, etc. return `200 OK` on direct load and browser refresh without shadowing `/api/*`.
- **Alternative container/Railway hosting:** `railway.toml`, `apps/web/railway.toml`, `apps/web/server.mjs`, `apps/web/Dockerfile`, and `docker-compose.yml` remain available if a persistent Node.js server (with native `/ws` and continuous 3s simulator loop) is desired later.

---

## 10. Technical Trade-Offs, Limitations & Design Decisions

1. **Serverless Vercel vs. Stateful `/ws`:** Vercel's `@vercel/express` adapter invokes the exported Express `serverlessApp` per HTTP request rather than keeping `src/server.ts`'s `http.Server` alive. As a result, `/ws` shows `RECONNECTING` on Vercel and the app relies on `3.5–4s` HTTP polling + demand-driven `maybeAdvanceDemoMatchServerless()`. Persistent `/ws` and uninterrupted 24/7 ticking work out of the box when running `src/server.ts` locally, in Docker, or on a persistent host.
2. **Demand-driven demo simulation on Vercel:** Zero idle compute cost on Vercel Hobby, atomic duplicate-ball prevention via MongoDB leases and `$inc`, **but** the match only ticks when traffic hits `/api/matches/:matchId` or `/balls` (not during completely idle periods).
3. **Optional Redis:** Leaving `REDIS_URL` empty keeps local and Vercel deployments simple with zero extra infrastructure. Single-instance mode uses in-process Pub/Sub, bounded in-memory rate limits, and MongoDB lease locks. Multi-instance horizontal scaling of Socket.IO requires Redis.
4. **In-memory access token + rotating `HttpOnly` refresh cookie:** Eliminates `localStorage` JWT exposure while keeping session persistence across reloads via `/api/auth/refresh`.
5. **No seeded demo/admin accounts:** `npm run db:seed` intentionally seeds only teams (`IND`, `AUS`), 22 players, and the `demo` match/innings, preventing default-credential exposure in public repos and production deployments.
6. **Pre-save chat rejection:** `POST /api/matches/:matchId/chat` rejects `BLOCKED`/`FLAGGED` messages before insertion (`422`), ensuring blocked content is never exposed in approved chat feeds. Note: as a result, the `/admin` moderation queue only holds messages flagged/blocked directly inside MongoDB or prior to pre-save rejection.
7. **Server-side Gemini fallbacks:** Missing keys, quota errors, or timeouts never crash the API or block ball generation; `source` (`GEMINI` vs. `FALLBACK`) clearly indicates provenance on every commentary line and Ask the Match log.
8. **Load testing scope:** Automated unit/integration tests verify correctness, concurrency guards, and replay integrity, but claims of 100k+ concurrent fans are intentionally **not** made without multi-instance Redis load testing.
9. **Unused `apps/api/src/vercel.ts`:** Retained on disk after `@vercel/express` auto-detected `src/app.ts`; harmless and unreferenced by `vercel.json`.
