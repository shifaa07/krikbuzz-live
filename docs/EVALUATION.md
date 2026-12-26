# Krikbuzz Live — Evaluation & Demo Walkthrough Guide

This guide provides a concise walkthrough for reviewers evaluating **Krikbuzz Live** locally.

---

## 1. Architecture Highlights

- **Monorepo:** `packages/shared` (DTOs, Zod schemas, cricket math), `apps/api` (Express + TypeScript + Mongoose + raw `/ws` + Socket.IO + Gemini), `apps/web` (React + Vite + TypeScript + Tailwind CSS).
- **Database:** MongoDB Atlas + Mongoose with unique compound indexes preventing duplicate ball sequence numbers (`{ matchId, cycleNumber, seq }`) and duplicate over predictions (`{ userId, matchId, cycleNumber, inningsNumber, targetOverNumber }`).
- **Real-Time Delivery:** Raw WebSocket endpoint at `/ws?matchId=demo&since=<seq>` performs ordered missed-ball replay before transitioning atomically to live streaming with zero gaps or duplicates.
- **Resilient AI & Scaling:** `GEMINI_API_KEY` powers commentary, chat moderation, and Ask the Match (`gemini-3.5-flash-lite`) with deterministic fallbacks. Redis is optional and falls back cleanly to single-instance mode.

---

## 2. Local Startup

1. Copy `.env.example` values into `apps/api/.env` and configure `MONGODB_URI` (and optionally `GEMINI_API_KEY` / `REDIS_URL`). Never commit `.env` files.
2. Install and build shared types:
   ```bash
   npm install
   npm run build:shared
   ```
   *(On Windows PowerShell with restricted script policies, substitute `npm.cmd`.)*
3. Seed the idempotent `demo` match (teams, players, match, and innings only — no fake users/balls/chat):
   ```bash
   npm run db:seed
   ```
4. Start both apps in separate terminals:
   ```bash
   npm run dev:api   # API, ball simulator & /ws on http://localhost:4000
   npm run dev:web   # Frontend on http://localhost:5173 (proxies /api and /ws)
   ```

---

## 3. Recommended Feature Demo Sequence

1. **Live Match Centre (`/matches/demo`):**
   - Observe the stadium broadcast scoreboard updating live every 3 seconds (runs, wickets, overs, run rate, recent balls, partnership, active batters/bowlers).
   - Switch between **Ball-by-Ball** commentary and **Full Scorecard** tabs.
2. **Account Registration (`/register` / `/login`):**
   - Register a real fan account (bcrypt hashing + JWT access token + rotating `HttpOnly` refresh cookie).
3. **Predictions (`/predictions`):**
   - Pick an over-runs bucket (`0-5`, `6-10`, or `11+`) before the target over begins.
   - Verify duplicate submission rejection and automatic locking once the over starts.
   - Wait for the over to complete to see exact (`10 pts`), adjacent (`3 pts`), or wrong (`0 pts`) settlement.
4. **Live Leaderboard (`/leaderboard`):**
   - Confirm rankings update live via WebSocket with standard competition tie ranks (`1, 1, 3`).
5. **Fan Chat (`/chat`):**
   - Send messages across two browser sessions to confirm real-time delivery.
   - Rapidly send >5 messages within 10 seconds to observe backend `429 RATE_LIMITED` enforcement.
   - Test moderation rejection (`422`) with abusive/spam input.
6. **Ask the Match (`/ask`):**
   - Try both live-match questions (`"Explain the current match situation."`), general cricket questions (`"What is a no-ball?"`, `"Explain LBW."`), combined player queries (`"Who is Virat Kohli?"`), and an out-of-scope question (`"What is the weather today?"`).
7. **Admin Controls (`/admin` — requires `ADMIN` role):**
   - Inspect health probes, AI telemetry, simulator controls (`STEP`, `BURST`, `START`, `PAUSE`, `SET_INTERVAL`, `RESET`), moderation queue, and audit logs.

---

## 4. Verification Commands

```bash
npm run test -w @krikbuzz/api        # Backend unit, model, WS, middleware & REST contract tests
npm run typecheck -w @krikbuzz/web   # Frontend TypeScript check
npm run build                        # Full monorepo production build (shared + api + web)
```

For endpoint contracts, error codes, and WebSocket event schemas, see [docs/API.md](./API.md). For deployment options, see [docs/DEPLOYMENT.md](./DEPLOYMENT.md).

