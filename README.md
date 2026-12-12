# Proctored Assessment Web App

A timed, single-question coding assessment that records integrity telemetry (tab switches, pastes, periodic snapshots) and gives reviewers a dashboard to audit each attempt.

| Candidate workspace | Reviewer audit |
|---|---|
| ![Workspace](docs/screenshots/02-workspace.png) | ![Audit](docs/screenshots/06-session-audit.png) |

- **Walkthrough (visual guide):** [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md)
- **Manual / exploratory test matrix:** [docs/TEST_MATRIX.md](docs/TEST_MATRIX.md)
- **Bug and edge-case log:** [docs/BUG_LOG.md](docs/BUG_LOG.md)

---

## Quick start

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev            # API on :3001 + Vite dev server on :5173
```

Open http://localhost:5173 for the candidate flow and http://localhost:5173/reviewer for the dashboard.
The local reviewer key is **`reviewer-demo-key`** (override with `REVIEWER_KEY`).

Production-style single process (API + built UI on one port):

```bash
npm run build
REVIEWER_KEY=change-me npm start      # http://localhost:3001
```

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | API port |
| `DB_FILE` | `data/assessment.db` | SQLite file (created automatically) |
| `REVIEWER_KEY` | `reviewer-demo-key` | Shared key for `/api/reviewer/*` |
| `ASSESSMENT_DURATION_MS` | `900000` | Only for demos/tests (E2E uses 8s) |

## Running the tests

```bash
npm test                  # unit + API integration (Vitest), ~1s
npm run test:coverage     # same, with coverage of business logic
npx playwright install chromium   # once
npm run build && npm run test:e2e # browser end-to-end (Playwright)
npm run test:all          # everything
```

If you already have Chrome installed you can skip the Playwright download: `PW_CHROME_PATH=/path/to/chrome npm run test:e2e`.

Current results: **126 Vitest tests** (89 unit, 37 integration) and **6 Playwright tests**, all passing. Coverage of server, shared and client logic modules: ~94% statements, ~90% branches.

| Suite | File | What it proves |
|---|---|---|
| Unit | `tests/unit/timing.test.js` | Deadline, grace classification, derived status, offset-corrected client countdown |
| Unit | `tests/unit/events.test.js` | Event validation, whitelist sanitizing (tampering), corrupt-row normalization |
| Unit | `tests/unit/flags.test.js` | Flag thresholds (exactly 3 vs 4 switches, 100 vs 101 chars), away-time pairing, score |
| Unit | `tests/unit/client-telemetry.test.js` | Onboarding validation, focus state machine under rapid switching, paste handling, telemetry queue (in-flight guard, retry, persistence) |
| Unit | `tests/unit/submitter.test.js` | Local caching, backoff retry with a stable submission id, double-click sharing, 409 handling |
| Integration | `tests/integration/api.test.js` | Every endpoint over HTTP with an in-memory DB and a fake clock: UC-01 to UC-06, auth, payload tampering, concurrent submits |
| E2E | `tests/e2e/*.spec.js` | Real browser: blocked onboarding; **start → focus switch → paste → submit → reviewer view**; rapid switching; refresh resume; offline at 00:00 then reconnect; roster polling |

## Architecture

```
shared/            Rules used by BOTH browser and server (durations, thresholds, timing math)
server/
  app.js           createApp({ db, clock, config }): dependency injection for tests
  http/            Express routes + auth/error middleware (thin: no business rules)
  services/        sessionService: all assessment rules (start, events, submit, reviewer views)
  domain/          Pure functions: event validation/normalization, flag aggregation
  db/              SQLite schema + repository (the only code that knows SQL)
client/src/
  lib/             Framework-free logic: focus tracker, telemetry queue, submitter, paste, snapshot
  hooks/ pages/ components/   React UI
tests/             unit/ integration/ e2e/
```

**Why this stack.** Express + React (Vite) + SQLite (`better-sqlite3`) keeps the moving parts small enough for a 5-hour box while still separating UI, HTTP, business rules and persistence. SQLite gives real transactions and a `UNIQUE` constraint for idempotency with zero setup; swapping to PostgreSQL only touches `server/db/`. Plain JavaScript (no TypeScript) was a time trade-off; validation at the API boundary covers the safety TypeScript would not give at runtime anyway.

**Key decisions**

- **The server owns time.** `expiresAt` is set from the server clock at `/start`. The client only displays a countdown, corrected by the measured server-client offset, so changing the OS clock gains nothing. Submissions are classified `on_time`, `within_grace` (30s, absorbs auto-submit latency) or `late` (flagged). Expired status is *derived* from the clock, so no cron job is needed.
- **Idempotent submit.** The client generates a `submissionId` and caches it with the code *before* sending. A retry with the same id gets `200` + `Idempotent-Replayed: true`; any other second submit gets `409 already_submitted`. The DB update is conditional (`WHERE submitted_at IS NULL`), so concurrent requests cannot both win.
- **Telemetry is at-least-once, stored exactly once.** Each event has a client id; the server de-duplicates with `UNIQUE(session_id, client_event_id)`. Batches are partially accepted: valid events are stored, invalid ones reported by index. Only whitelisted fields are kept.
- **Clean focus signals.** `blur`, `focus` and `visibilitychange` fire in overlapping combinations. A small state machine turns them into strictly alternating blur/focus events with strictly increasing timestamps.
- **Nothing crashes the reviewer.** Stored rows are normalized defensively; unreadable payloads or unknown types become `corrupt` events that render as a hatched "Unreadable telemetry event" row, and every timeline row sits in its own error boundary.
- **Privacy by default.** Paste events record the length only, never the content. Tokens are stored as SHA-256 hashes.

## API

All responses are JSON. Errors look like `{ "error": { "code", "message", "details?" } }`.

| Method & path | Auth | Success | Notable errors |
|---|---|---|---|
| `POST /api/sessions/start` `{name, email, consent:{webcam,screen}}` | none | `201` token, `expiresAt`, `serverNow`, question | `400` field errors, `409 active_session_exists` |
| `GET /api/sessions/current` (resume after refresh) | Bearer | `200` | `401` |
| `POST /api/sessions/events` `{events:[{id,type,ts,data}]}` | Bearer | `202 {accepted, duplicates, rejected[]}` | `400`, `409 session_closed`, `413` (>200 events) |
| `POST /api/sessions/submit` `{code, submissionId, reason}` | Bearer | `201`, or `200` replay | `400`, `409 already_submitted`, `413` |
| `GET /api/reviewer/sessions` | `x-reviewer-key` | `200 {sessions}` with status, score, flaggedEventCount, flags | `401` |
| `GET /api/reviewer/sessions/:id` | `x-reviewer-key` | `200` full audit: code, events, flags, stats, away intervals | `401`, `404` |

Event types: `integrity_blur`, `integrity_focus`, `clipboard_paste` (`length`, `readable`), `snapshot_capture` (`image` data URL ≤ 80 KB, `source`), `session_resumed`.

### Flags and score

| Flag | Rule | Severity |
|---|---|---|
| `excessive_tab_switches` | more than 3 blur events | high |
| `large_paste` | any paste over 100 characters | high |
| `late_submission` | submitted after deadline + 30s grace | high |
| `long_absence` | total time away over 60s | medium |
| `missing_snapshots` | fewer snapshots than expected (one interval of slack) | medium |
| `clock_skew` | client and server timestamps disagree by over 2 min | medium |
| `corrupt_telemetry` | stored events that cannot be read | low |

**Score** is an *integrity* score (100 = no concerns): minus 5 per tab switch, 15 per large paste, 10 for long absence, 20 for late, 2 per missing snapshot (up to 10), 10 for clock skew. It is a triage aid for reviewers, not a correctness grade of the code. **Flagged events** = tab switches + large pastes + unreadable events.

## Scope notes and known limitations

- **Webcam:** a real camera frame is used if the browser grants access; otherwise a synthetic canvas frame is captured (allowed by the brief). "Screen monitoring" means tab focus and paste telemetry, not screen recording.
- **Reviewer auth** is a single shared key, enough for an internal tool demo. Production would use SSO with per-reviewer accounts and an audit log of who viewed what.
- **No server-side auto-finalize.** If a candidate closes the tab and never returns, the session shows as *Expired* with no code. A next step would be periodic draft sync so the server can finalize the last draft at the deadline.
- **No rate limiting** on `/start` or `/events`; add per-IP and per-token limits before real use.
- **Telemetry can be suppressed** by a determined candidate (e.g. disabling JavaScript). Missing snapshots are flagged precisely because silence is itself a signal.
- The code is not executed or graded; "score" is integrity only.

## AI usage disclosure

This project was built with **Claude (Anthropic)** in a single chat session, as permitted by the assignment's AI policy. The chat link is shared with the submission.

- **How it was used:** I drafted the architecture, server and client code, all three test suites, the walkthrough screenshot script, and this documentation from the assignment brief. It also ran the tests and the browser flows in a sandbox and fixed the bugs listed in [docs/BUG_LOG.md](docs/BUG_LOG.md).
 **What I did:** I set up the Git repository under my own account and pushed it to GitHub. I applied the Windows compatibility changes to `package.json`, `server/index.js` and `playwright.config.js` (with Claude's guidance) after finding that the original scripts used Unix-only syntax. I reviewed the README, test matrix and bug log. 
- **Ownership:** I have read the code and can explain every module, the timing and idempotency design, and the tests.
