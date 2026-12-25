# Krikbuzz Live — API Reference

All REST endpoints return a uniform JSON envelope:

```json
{ "ok": true, "data": {} }
```

On error:

```json
{
  "ok": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable explanation",
    "details": {}
  }
}
```

Authenticated routes require `Authorization: Bearer <accessToken>`. The refresh token is stored in an `HttpOnly`, `SameSite=Lax` cookie named `kb_refresh` scoped to `/api/auth`.

---

## Health

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Liveness check (`{ status: "ok", service: "krikbuzz-api" }`) |
| `GET` | `/api/ready` | Public | Readiness check for MongoDB and Redis (`503` if MongoDB is down) |

---

## Auth (`/api/auth`)

`POST /register` and `POST /login` are rate-limited to `15` requests per `15` minutes.

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Register a new `FAN` account; returns `{ accessToken, user }` (`201`) |
| `POST` | `/api/auth/login` | Public | Authenticate user and set `kb_refresh` cookie |
| `POST` | `/api/auth/refresh` | Cookie | Rotate `kb_refresh` cookie and issue a fresh `accessToken` |
| `POST` | `/api/auth/logout` | Cookie | Revoke refresh token and clear `kb_refresh` cookie |
| `GET` | `/api/auth/me` | Bearer | Return the authenticated user's profile |

---

## Matches, Scorecards & Commentary (`/api/matches`)

| Method | Path | Auth | Query / Body | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/matches` | Public | — | List all matches |
| `GET` | `/api/matches/:matchId` | Public | — | Authoritative live match snapshot |
| `GET` | `/api/matches/:matchId/scorecard` | Public | — | Full batting, bowling, extras, and fall of wickets |
| `GET` | `/api/matches/:matchId/balls` | Public | `since`, `fromSeq`, `limit` (1–100, default `50`), `cycle` | Replay stored balls after `since` / `fromSeq` |
| `GET` | `/api/matches/:matchId/commentary` | Public | `limit` (1–80, default `30`), `beforeSeq` | Reverse-chronological ball commentary feed |

---

## Predictions & Leaderboard

`POST /predictions` is rate-limited to `12` requests per `60` seconds.

| Method | Path | Auth | Query / Body | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/matches/:matchId/predictions/active` | Optional | — | Current open prediction window (plus caller's predictions when signed in) |
| `POST` | `/api/matches/:matchId/predictions` | Bearer | `{ inningsNumber, targetOverNumber, kind, choice }` | Submit prediction (`201`). Returns `409 OVER_LOCKED` or `409 DUPLICATE_PREDICTION` on conflict |
| `GET` | `/api/matches/:matchId/predictions/me` | Bearer | — | Authenticated user's predictions for the match |
| `GET` | `/api/matches/:matchId/leaderboard` | Public | `limit` (1–100, default `25`) | Ranked leaderboard with tied competition ranks (`1, 1, 3`) |

---

## Fan Chat & Ask the Match

`POST /ask` is rate-limited to `5` requests per `60` seconds. Chat enforces `5` messages per `10` seconds per user.

| Method | Path | Auth | Query / Body | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/matches/:matchId/chat` | Public | `limit` (1–100, default `50`), `before` (ISO datetime) | Approved chat messages |
| `POST` | `/api/matches/:matchId/chat` | Bearer | `{ body }` | Validate, moderate, persist, and broadcast message (`201`). Errors: `429 RATE_LIMITED`, `422 CHAT_MODERATION_BLOCKED` / `CHAT_MODERATION_FLAGGED`, `403 USER_MUTED` |
| `POST` | `/api/matches/:matchId/ask` | Bearer | `{ question }` | Ask the Match AI assistant (`LIVE_MATCH`, `GENERAL_CRICKET`, `MATCH_AND_CRICKET`, `OUT_OF_SCOPE`) |
| `GET` | `/api/matches/:matchId/ask/history` | Bearer | — | Caller's last `15` Ask the Match entries |

---

## Admin (`/api/admin`)

All routes require `ADMIN` role (`403` otherwise).

| Method | Path | Body | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/overview` | — | Health, connected sockets, AI telemetry, demo match state, counts, and recent audit logs |
| `POST` | `/api/admin/matches/:matchId/simulate` | `{ action, count?, intervalMs? }` | Actions: `STEP`, `BURST`, `START`, `PAUSE`, `SET_INTERVAL`, `RESET` |
| `GET` | `/api/admin/matches/:matchId/moderation` | — | Recent `FLAGGED` and `BLOCKED` chat messages (limit `50`) |
| `PATCH` | `/api/admin/chat/:messageId` | `{ action, muteMinutes? }` | Actions: `APPROVE`, `DELETE`, `MUTE_USER` |
| `GET` | `/api/admin/audit-logs` | — | Last `50` admin/simulation audit log entries |

---

## Rate Limits

- **Global `/api` limiter:** `180` requests / `60` seconds (sets `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `Retry-After` on `429`).
- **Auth (`/register`, `/login`):** `15` requests / `15` minutes.
- **Predictions (`POST`):** `12` requests / `60` seconds.
- **Fan Chat (`POST`):** `5` messages / `10` seconds per user.
- **Ask the Match (`POST`):** `5` requests / `60` seconds per user.

---

## Real-Time WebSockets

### Raw WebSocket Endpoint

```text
ws://<host>:4000/ws?matchId=demo&since=<lastSeq>
```

- Browser upgrades with an untrusted `Origin` header are rejected with `HTTP/1.1 403 Forbidden`.
- Invalid `matchId` values (must match `/^[a-zA-Z0-9_-]{1,64}$/`) receive `{ type: "error", code: "INVALID_MATCH_ID" }` and close with code `1008`.
- On connect, missed balls with `seq > since` are replayed in ascending order before flushing buffered live balls and entering live streaming mode (no gaps or duplicates).

| Event `type` | Payload Summary |
| :--- | :--- |
| `ball` | Delivery event with `seq`, `replayed`, full `ball` DTO, and updated `score` |
| `ball_commentary` | Async commentary update (`ballId`, `seq`, `text`, `source`) |
| `prediction_locked` | Emitted when a target over begins |
| `prediction_settled` | Emitted when an over finishes with actual runs and bucket |
| `points_awarded` | Summary of points awarded for settled predictions |
| `leaderboard_update` | Updated top leaderboard entries |
| `chat_message` | Approved live chat message |
| `chat_deleted` | Message removal following admin moderation |

### Socket.IO

Socket.IO remains available at `/socket.io` on the same HTTP server for clients joining `match:<matchId>` rooms.
