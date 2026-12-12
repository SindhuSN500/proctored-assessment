# Proctored Assessment Web App

A timed, single-question coding assessment that records integrity telemetry (tab switches, pastes, periodic snapshots) and gives reviewers a dashboard to audit each attempt. Candidates can answer in **Java (default), Python, C, C++, JavaScript or C#**.

| Candidate workspace | Reviewer audit |
|---|---|
| ![Workspace](docs/screenshots/02-workspace.png) | ![Audit](docs/screenshots/06-session-audit.png) |

- **Walkthrough (visual guide):** [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md)
- **Manual / exploratory test matrix:** [docs/TEST_MATRIX.md](docs/TEST_MATRIX.md)
- **Bug and edge-case log:** [docs/BUG_LOG.md](docs/BUG_LOG.md)

---

## Quick start

Requirements: Node.js 22.13 or newer (the database uses Node's built-in `node:sqlite`, so `npm install` compiles nothing).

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

On Windows PowerShell set the variable first: `$env:REVIEWER_KEY="change-me"; npm start`.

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

Current results: **215 Vitest tests** (158 unit, 57 integration) and **10 Playwright tests**, all passing. Coverage of server, shared and client logic modules: ~94% statements, ~90% branches.

| Suite | File | What it proves |
|---|---|---|
| Unit | `tests/unit/timing.test.js` | Deadline, grace classification, derived status, offset-corrected client countdown |
| Unit | `tests/unit/events.test.js` | Event validation, whitelist sanitizing (tampering), corrupt-row normalization |
| Unit | `tests/unit/flags.test.js` | Flag thresholds (exactly 3 vs 4 switches, 100 vs 101 chars), away-time pairing, score |
| Unit | `tests/unit/client-telemetry.test.js` | Onboarding validation, focus state machine under rapid switching, paste handling, telemetry queue (in-flight guard, retry, persistence) |
| Unit | `tests/unit/submitter.test.js` | Local caching, backoff retry with a stable submission id, double-click sharing, 409 handling, language kept in the cached payload |
| Unit | `tests/unit/languages.test.js` | The six languages, Java default, strict id validation, starter code, language-independent question |
| Unit | `tests/unit/problemTests.test.js` | Every problem test case (sample and hidden) follows the input format and constraints, has exactly one answer, and that answer matches the expected output (checked by a reference solution) |
| Unit | `tests/unit/workspace.test.js` | Per-language drafts survive switching and refresh, starter code on first visit, tampered storage ignored; editor indentation rules |
| Integration | `tests/integration/api.test.js` | Every endpoint over HTTP with an in-memory DB and a fake clock: UC-01 to UC-06, auth, payload tampering, concurrent submits, submissions in each language, language validation, auto-submit language, language-switch telemetry, hidden test cases never sent to candidates but returned to reviewers |
| Integration | `tests/integration/migration.test.js` | An existing database without the `language` column is upgraded in place and old rows survive |
| E2E | `tests/e2e/*.spec.js` | Real browser: blocked onboarding; **start → focus switch → paste → submit → reviewer view**; rapid switching; refresh resume; offline at 00:00 then reconnect (with the selected language); roster polling; language switching keeps drafts, timer and paste count; refresh keeps language; auto-indent; candidates see only sample test cases while reviewers see sample and hidden ones |

## Architecture

```
shared/            Rules used by BOTH browser and server (durations, thresholds, timing math,
                   supported languages + starter code in languages.js)
server/
  app.js           createApp({ db, clock, config }): dependency injection for tests
  http/            Express routes + auth/error middleware (thin: no business rules)
  services/        sessionService: all assessment rules (start, events, submit, reviewer views)
  domain/          Pure functions: event validation/normalization, flag aggregation
  db/              SQLite schema + repository (the only code that knows SQL)
client/src/
  lib/             Framework-free logic: focus tracker, telemetry queue, submitter, paste, snapshot,
                   workspace (per-language drafts), editorKeys (indentation), highlight
  hooks/ pages/ components/   React UI
tests/             unit/ integration/ e2e/
```

**Why this stack.** Express + React (Vite) + SQLite (Node's built-in `node:sqlite`) keeps the moving parts small enough for a 5-hour box while still separating UI, HTTP, business rules and persistence. SQLite gives real transactions and a `UNIQUE` constraint for idempotency with zero setup; swapping to PostgreSQL only touches `server/db/`. Plain JavaScript (no TypeScript) was a time trade-off; validation at the API boundary covers the safety TypeScript would not give at runtime anyway.

**Key decisions**

- **The server owns time.** `expiresAt` is set from the server clock at `/start`. The client only displays a countdown, corrected by the measured server-client offset, so changing the OS clock gains nothing. Submissions are classified `on_time`, `within_grace` (30s, absorbs auto-submit latency) or `late` (flagged). Expired status is *derived* from the clock, so no cron job is needed.
- **Idempotent submit.** The client generates a `submissionId` and caches it with the code *before* sending. A retry with the same id gets `200` + `Idempotent-Replayed: true`; any other second submit gets `409 already_submitted`. The DB update is conditional (`WHERE submitted_at IS NULL`), so concurrent requests cannot both win.
- **Telemetry is at-least-once, stored exactly once.** Each event has a client id; the server de-duplicates with `UNIQUE(session_id, client_event_id)`. Batches are partially accepted: valid events are stored, invalid ones reported by index. Only whitelisted fields are kept.
- **Clean focus signals.** `blur`, `focus` and `visibilitychange` fire in overlapping combinations. A small state machine turns them into strictly alternating blur/focus events with strictly increasing timestamps.
- **Nothing crashes the reviewer.** Stored rows are normalized defensively; unreadable payloads or unknown types become `corrupt` events that render as a hatched "Unreadable telemetry event" row, and every timeline row sits in its own error boundary.
- **One question, six languages.** The problem uses stdin/stdout, so the statement, input/output format, constraints and samples are identical in every language. `shared/languages.js` is the single list of languages, used by the dropdown, the editor's highlighting and indentation, and the API's validation.
- **Privacy by default.** Paste events record the length only, never the content. Tokens are stored as SHA-256 hashes.

## Multi-language support

- **Selection.** A dropdown above the editor offers Java (default), Python, C, C++, JavaScript and C#. It is disabled, like the editor, once the answer is submitted or time runs out.
- **Separate drafts.** The workspace keeps one draft per language (`client/src/lib/workspace.js`). The first time a language is opened it shows that language's starter code, which reads the input exactly as the statement describes. Switching back restores what the candidate wrote. All drafts are autosaved locally, so a refresh restores the selected language and every draft.
- **Editor.** A transparent textarea sits on top of a highlight.js layer, so highlighting follows the selected language while paste capture keeps working exactly as before. Line numbers stay; Tab/Shift+Tab use the language's indent (4 spaces, or 2 for JavaScript); Enter keeps indentation and indents after `{ ( [` (and after `:` in Python).
- **Nothing else changes on a switch.** It is client-side only: same session, same server deadline, same countdown. Loading starter code sets the textarea value directly; it is not a clipboard event, so it can't produce a paste violation. Each switch is logged as a `language_change` event so reviewers see it on the timeline, and it is never flagged.
- **Submission.** Manual and automatic submissions send `{ code, language }`. The cached payload used for offline retry includes the language, so a retry after a refresh sends exactly what was captured at 00:00.
- **Server.** `language` must be one of `java, python, c, cpp, javascript, csharp` (exact, lowercase ids), otherwise the request gets `400`. It is stored in the new `sessions.language` column.
- **Reviewer.** The roster has a Language column (the submitted language, or the currently selected one for attempts still in progress). The audit page shows the language and number of switches, and highlights the code with the right grammar. All integrity logs, timestamps, snapshots and flags are unchanged.
- **No code execution.** The app does not run submitted code (it didn't before either), so there is no compiler or sandbox to extend.

**Database change.** One nullable column, `sessions.language TEXT`, added by an idempotent migration (`server/db/database.js`, `COLUMN_MIGRATIONS`) that runs on startup. Existing databases are upgraded in place. Rows submitted before this change have `NULL` and are reported as JavaScript, the only language the app supported then.

## Problem test cases

The problem comes with its own test cases, defined in `shared/constants.js` (`QUESTION.testCases`), the same for every language:

| Test | Visibility | Input (n / nums / target) | Expected | What it checks |
|---|---|---|---|---|
| sample-1 | Sample | `4` / `2 7 11 15` / `9` | `0 1` | Basic case |
| sample-2 | Sample | `3` / `3 2 4` / `6` | `1 2` | Must not reuse the same element (3 + 3) |
| hidden-duplicates | Hidden | `2` / `3 3` / `6` | `0 1` | Equal values at two different indices |
| hidden-negatives | Hidden | `4` / `-1 -2 -3 -5` / `-8` | `2 3` | All numbers negative |
| hidden-zeros | Hidden | `4` / `0 4 3 0` / `0` | `0 3` | Target 0 with two zeros far apart |
| hidden-extremes | Hidden | `5` / `1000000000 1 2 3 -1000000000` / `0` | `0 4` | Values at the ±10^9 limits |
| hidden-last-pair | Hidden | `5` / `2 5 5 11 30` / `41` | `3 4` | Answer is the last two elements |

- **Candidates see only the samples**, in the problem statement. Hidden cases are never sent to the browser: the candidate endpoints include only `samples`, and a test asserts that no hidden input appears in their responses.
- **Reviewers see all of them** in a "Problem test cases" table next to the submitted code (`problemTestCases` on the reviewer detail endpoint), so they can check the solution against edge cases.
- **Not executed.** The app has no code execution engine, so there is no automatic pass/fail: the reviewer checks the code by reading it. Adding a sandboxed runner (e.g. per-language containers or a judge service) would be the next step if automatic grading is needed.
- **The test cases themselves are tested.** `tests/unit/problemTests.test.js` runs a reference solution over every case and fails if an input breaks the stated format or constraints, has more than one valid answer, or doesn't match its expected output.

## API

All responses are JSON. Errors look like `{ "error": { "code", "message", "details?" } }`.

| Method & path | Auth | Success | Notable errors |
|---|---|---|---|
| `POST /api/sessions/start` `{name, email, consent:{webcam,screen}}` | none | `201` token, `expiresAt`, `serverNow`, question | `400` field errors, `409 active_session_exists` |
| `GET /api/sessions/current` (resume after refresh) | Bearer | `200` | `401` |
| `POST /api/sessions/events` `{events:[{id,type,ts,data}]}` | Bearer | `202 {accepted, duplicates, rejected[]}` | `400`, `409 session_closed`, `413` (>200 events) |
| `POST /api/sessions/submit` `{code, language, submissionId, reason}` | Bearer | `201`, or `200` replay (both include `language`) | `400` (incl. missing/unsupported `language`), `409 already_submitted`, `413` |
| `GET /api/reviewer/sessions` | `x-reviewer-key` | `200 {sessions}` with status, score, flaggedEventCount, flags, `language`, `currentLanguage` | `401` |
| `GET /api/reviewer/sessions/:id` | `x-reviewer-key` | `200` full audit: code, `language`, `currentLanguage`, events, flags, stats (incl. `languageSwitches`), away intervals | `401`, `404` |

`/start` and `/current` now return the question as `statement`, `inputFormat`, `outputFormat`, `constraints` and `samples` (sample test cases only), plus `languages` and `defaultLanguage`. The reviewer detail endpoint adds `problemTestCases` (sample and hidden). `language` is `null` until something is submitted; `currentLanguage` is the submitted language, or the last one selected (Java if none).

Event types: `integrity_blur`, `integrity_focus`, `clipboard_paste` (`length`, `readable`), `snapshot_capture` (`image` data URL ≤ 80 KB, `source`), `session_resumed`, `language_change` (`from`, `to`: two different supported ids; informational, never flagged).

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
- The code is not executed or graded in any language; "score" is integrity only.

## AI usage disclosure

This project was built with **Claude (Anthropic)** in a single chat session, as permitted by the assignment's AI policy. The chat link is shared with the submission.

- **How it was used:** Claude drafted the architecture, server and client code, all three test suites, the walkthrough screenshot script, and this documentation from the assignment brief. It also ran the tests and the browser flows in a sandbox and fixed the bugs listed in [docs/BUG_LOG.md](docs/BUG_LOG.md). In a follow-up in the same chat, Claude implemented the multi-language feature from the requirements list I gave it (language list, Java default, per-language drafts, backend validation and storage, reviewer display, tests and docs), switched the database driver to `node:sqlite` after `better-sqlite3` failed to install on Windows, and wrote the changes into my local copy. It then added the problem's sample and hidden test cases (an earlier attempt had added a panel where candidates wrote their own test cases; I asked for it to be replaced, since test cases should come with the problem).
- **What I did:** I set up the Git repository under my own account and pushed it to GitHub. I applied the Windows compatibility changes to `package.json`, `server/index.js` and `playwright.config.js` with Claude's guidance, after it pointed out that the original scripts used Unix-only syntax. I asked for the multi-language feature with a written list of requirements, ran the install and test suite on my Windows machine, and reviewed the README, test matrix and bug log.
- **Ownership:** I have read the code and can explain every module, the timing and idempotency design, and the tests.
