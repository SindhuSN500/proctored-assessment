# Proctored Assessment Web App

A timed, single-question coding assessment that records integrity telemetry (tab switches, pastes, periodic snapshots) and gives reviewers a dashboard to audit each attempt. Candidates can answer in **Java (default), Python, C, C++, JavaScript or C#**, and a live camera check watches for a missing face, extra faces and mobile phones.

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

Current results: **282 Vitest tests** (208 unit, 74 integration) and **20 Playwright tests**, all passing. Coverage of server, shared and client logic modules: ~94% statements, ~90% branches.

| Suite | File | What it proves |
|---|---|---|
| Unit | `tests/unit/timing.test.js` | Deadline, grace classification, derived status, offset-corrected client countdown |
| Unit | `tests/unit/events.test.js` | Event validation, whitelist sanitizing (tampering), corrupt-row normalization |
| Unit | `tests/unit/flags.test.js` | Flag thresholds (exactly 3 vs 4 switches, 100 vs 101 chars), away-time pairing, score |
| Unit | `tests/unit/client-telemetry.test.js` | Onboarding validation, focus state machine under rapid switching, paste handling, telemetry queue (in-flight guard, retry, persistence) |
| Unit | `tests/unit/submitter.test.js` | Local caching, backoff retry with a stable submission id, double-click sharing, 409 handling, language kept in the cached payload |
| Unit | `tests/unit/languages.test.js` | The six languages, Java default, strict id validation, starter code, language-independent question |
| Unit | `tests/unit/cameraTracker.test.js` | Live camera tracking: debounce (blinks and one-frame misdetections ignored), missing/extra faces, phone seen and gone, strictly increasing timestamps, "unavailable" reported once |
| Unit | `tests/unit/problemTests.test.js` | Every problem test case (sample and hidden) follows the input format and constraints, has exactly one answer, and that answer matches the expected output (checked by a reference solution) |
| Unit | `tests/unit/workspace.test.js` | Per-language drafts survive switching and refresh, starter code on first visit, tampered storage ignored; editor indentation rules |
| Integration | `tests/integration/api.test.js` | Every endpoint over HTTP with an in-memory DB and a fake clock: UC-01 to UC-06, auth, payload tampering, concurrent submits, submissions in each language, language validation, auto-submit language, language-switch telemetry, hidden test cases never sent to candidates but returned to reviewers |
| Integration | `tests/integration/migration.test.js` | An existing database without the `language` column is upgraded in place and old rows survive |
| E2E | `tests/e2e/integrity-telemetry.spec.js` | The integrity scenario end to end: 4 tab switches (with the return warning each time), a 150-character paste, a 65-second wait for the 30-second snapshots, submit, then the reviewer page shows 4 switches, the large paste, both flags, the flagged-event count and the snapshot gallery; leaving through another address is recorded too |
| E2E | `tests/e2e/*.spec.js` | Real browser: blocked onboarding; **start → focus switch → paste → submit → reviewer view**; rapid switching; refresh resume; offline at 00:00 then reconnect (with the selected language); roster polling; language switching keeps drafts, timer and paste count; refresh keeps language; auto-indent; candidates see only sample test cases while reviewers see sample and hidden ones; live camera check on a real (fake-device) video stream reports "no face" and shows it to the reviewer; no-camera fallback; submit confirmation (cancel, Escape, double-click), reset code, sample test console |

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
                   workspace (per-language drafts), editorKeys (indentation), highlight,
                   cameraTracker (debounced face/phone statuses), cameraDetector (on-device models)
  public/models/   Face (BlazeFace) and object (CenterNet/COCO) model files, served by the app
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
- **Integrity telemetry is never silently lost.** Leaving the assessment page itself (reload, closing the tab, typing another address) is recorded as a `navigation` blur when the page goes away and paired with a focus when the candidate comes back, so it counts as a tab switch. The header has no links during the test. On return the candidate sees a "You left the assessment" warning with the running count. At submit, anything still queued is sent inside the submission and stored (de-duplicated by event id) before the session is finalized. Every snapshot carries its capture time and the first 8 characters of the session id; the server rejects one stamped for a different session. Frames without a camera are labelled **Mock capture** on the image and on the reviewer page.
- **Privacy by default.** Paste events record the length only, never the content. Tokens are stored as SHA-256 hashes.

## Candidate workspace

A coding-platform style screen, sized to fit a laptop without page scrolling:

- **Split screen:** the problem (statement, input/output format, constraints, samples) scrolls on the left; the editor fills the right.
- **Editor toolbar:** language dropdown, a "Draft saved on this device" indicator, and **Reset code**. Reset needs a second click within 4 seconds and only restores the starter code of the current language.
- **Test case console** under the editor: one tab per sample test case (Sample 0, Sample 1) with input and expected output. It states plainly that code is not run here and that the submission is checked against these and hidden test cases. Hidden test data never reaches the browser.
- **Submit confirmation:** "Submit your solution?" names the language being submitted and warns that you can submit only once. It closes only with "Keep working" or Escape (see BUG-13). Auto-submit at 00:00 skips it.
- **No code execution** (a deliberate scope choice): there is no Run button and no automatic pass/fail. Reviewers check the code against the problem's test cases.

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

## Live camera tracking (faces and phones)

While the assessment runs, the webcam video is analysed **on the candidate's device** about once a second using [Human](https://github.com/vladmandic/human) (MIT): BlazeFace for faces and CenterNet (trained on COCO, which includes the "cell phone" class) for phones. The model files (~4.8 MB) are served by this app from `client/public/models`, so nothing is downloaded from the internet during an exam, and the detector library is only loaded once an assessment with a working camera starts.

| What | Reported when | Event | Reviewer flag |
|---|---|---|---|
| Face in view | exactly one face for 1s | `face_status: present` | none |
| No face | no face for 2s | `face_status: missing` | `face_not_visible` (medium) when missing for **more than 30s in total** |
| Extra person | 2+ faces for 1.5s | `face_status: multiple` (with count) | `multiple_faces` (high), every time |
| Phone | a phone (≥40% confidence) for 1s | `phone_status: visible` (with confidence) | `phone_detected` (high), every time |
| Phone put away | no phone for 2s after one was seen | `phone_status: gone` | none |
| No camera / detector failed | once, at start | `face_status: unavailable` | `camera_tracking_unavailable` (low) |

- **Debounced.** `client/src/lib/cameraTracker.js` only reports a status once it has held for its confirmation time, so blinking, a hand passing the lens or a one-frame misdetection creates no event. Each event is timestamped when the status *started*, so the reviewer's durations are accurate.
- **Visible to the candidate.** The status bar shows "Face in view", "No face detected", "More than one face" or "Phone detected" live, so monitoring is transparent. The consent text on the first screen describes the check.
- **Privacy.** Only statuses and counts are sent (plus the 30-second snapshots that already existed); the analysed frames never leave the browser.
- **Reviewer view.** Timeline rows ("No face on camera", "2 faces on camera", "Phone seen on camera (82% confidence)"), a "Camera check" fact (seconds without a face, extra-face and phone counts), flag chips on the roster, and score penalties (phone −20, extra face −15, face missing >30s −10).
- **Limitations.** Detection is probabilistic: poor lighting, an unusual angle or a phone mostly out of frame can be missed, and a phone-shaped object can occasionally be mistaken for one. Flags are prompts for the reviewer to look at the snapshots and timeline, not proof. Like all client-side telemetry, a determined candidate could tamper with it; "unavailable" and missing snapshots make that visible. It needs WebGL; on very old machines analysis is slower but still runs.

### Evidence snapshots and warnings

When the camera check confirms **more than one face**, **a phone**, or **no face**, the app immediately:

- records the event (more than one face and a phone are high-severity flags; each counts as a flagged event, and so does any stretch of 10 s or more without a face);
- takes an **evidence snapshot** of that moment, with a red banner saying why ("2+ FACES ON CAMERA") and the face count; at most one per kind of problem every 10 s;
- for a second face or a phone, tells the candidate in a dialog that it has been recorded.

Snapshots are 320×240. On the reviewer page every snapshot (gallery or timeline) opens full size in a viewer: ← / → to move, Esc to close, a Download button, and a text description (time, webcam or mock, why it was taken, faces seen) used as its alt text. The gallery can show only the evidence snapshots. The roster's snapshot count links straight to the gallery.

## Question bank (reviewers add questions)

Reviewers manage questions under **Reviewer → Questions** (`/reviewer/questions`):

- **Add / edit** a question: title, statement (`backticks` show as code), input format, output format, constraints, a **time limit** (5–120 minutes), and any number of **sample** test cases (shown to candidates; at least one required) and **hidden** ones (reviewers only). The same validation runs in the form and on the server.
- **On / off:** each new attempt gets **one active question at random**, with that question's time limit. If every question is off, candidates are told no question is available (`503 no_active_questions`).
- **Edits never change past attempts.** Each attempt stores a copy of the question it was given (`sessions.question_json`); the reviewer's audit page shows that copy and all its test cases. Attempts from before the bank existed used the built-in Two Sum question.
- **Delete** is only possible for a question no candidate has been given (`409 question_in_use` otherwise); switch it off instead.
- A new database starts with the built-in Two Sum question. `ASSESSMENT_DURATION_MS`, if set, overrides every question's time limit (used by tests).

| Endpoint (all need `x-reviewer-key`) | Does |
|---|---|
| `GET /api/reviewer/questions` | List, with `active` and `attempts` (times given to candidates) |
| `POST /api/reviewer/questions` | Create → `201`; `400` with field errors |
| `GET /api/reviewer/questions/:id` | One question → `404` if unknown |
| `PUT /api/reviewer/questions/:id` | Replace (new attempts only) |
| `PATCH /api/reviewer/questions/:id` `{active}` | Switch on or off |
| `DELETE /api/reviewer/questions/:id` | `204`; `409 question_in_use` if used |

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
| `POST /api/sessions/submit` also accepts `events:[…]` (≤200): unsent telemetry, stored before finalizing | Bearer | as below | `400` if not an array, `413` if too many |
| `POST /api/sessions/events` `{events:[{id,type,ts,data}]}` | Bearer | `202 {accepted, duplicates, rejected[]}` | `400`, `409 session_closed`, `413` (>200 events) |
| `POST /api/sessions/submit` `{code, language, submissionId, reason}` | Bearer | `201`, or `200` replay (both include `language`) | `400` (incl. missing/unsupported `language`), `409 already_submitted`, `413` |
| `GET /api/reviewer/sessions` | `x-reviewer-key` | `200 {sessions}` with status, score, flaggedEventCount, flags, `language`, `currentLanguage` | `401` |
| `GET /api/reviewer/sessions/:id` | `x-reviewer-key` | `200` full audit: code, `language`, `currentLanguage`, events, flags, stats (incl. `languageSwitches`), away intervals | `401`, `404` |

`/start` and `/current` now return the question as `statement`, `inputFormat`, `outputFormat`, `constraints` and `samples` (sample test cases only), plus `languages` and `defaultLanguage`. The reviewer detail endpoint adds `problemTestCases` (sample and hidden). `language` is `null` until something is submitted; `currentLanguage` is the submitted language, or the last one selected (Java if none).

Event types: `integrity_blur`, `integrity_focus`, `clipboard_paste` (`length`, `readable`), `snapshot_capture` (`image` data URL ≤ 80 KB, `source`), `session_resumed`, `language_change` (`from`, `to`: two different supported ids; informational, never flagged), `face_status` (`status`: present/missing/multiple/unavailable, `count`), `phone_status` (`status`: visible/gone, `score`).

### Flags and score

| Flag | Rule | Severity |
|---|---|---|
| `excessive_tab_switches` | more than 3 blur events | high |
| `large_paste` | any paste over 100 characters | high |
| `late_submission` | submitted after deadline + 30s grace | high |
| `long_absence` | total time away over 60s | medium |
| `missing_snapshots` | fewer snapshots than expected (one interval of slack) | medium |
| `clock_skew` | client and server timestamps disagree by over 2 min | medium |
| `phone_detected` | a phone seen on camera (each time) | high |
| `multiple_faces` | more than one face on camera (each time) | high |
| `face_not_visible` | no face on camera for over 30s in total | medium |
| `camera_tracking_unavailable` | no camera, or the detector could not start | low |
| `corrupt_telemetry` | stored events that cannot be read | low |

**Score** is an *integrity* score (100 = no concerns): minus 5 per tab switch, 15 per large paste, 10 for long absence, 20 for late, 2 per missing snapshot (up to 10), 10 for clock skew, 20 per phone sighting, 15 per extra-face sighting, 10 if the face was missing for over 30s. It is a triage aid for reviewers, not a correctness grade of the code. **Flagged events** = tab switches + large pastes + unreadable events + phone sightings + extra-face sightings.

## Scope notes and known limitations

- **Webcam:** a real camera frame is used if the browser grants access; otherwise a synthetic canvas frame is captured (allowed by the brief) and the live camera check reports itself as unavailable. "Screen monitoring" means tab focus and paste telemetry, not screen recording.
- **Background tabs:** browsers slow down timers in hidden tabs, so periodic snapshots nearly stop while the candidate is on another tab. Queued events are sent the moment the tab is hidden, a fresh snapshot is taken when the candidate returns, and the gap shows up as `long_absence` / `missing_snapshots`.
- **Reviewer auth** is a single shared key, enough for an internal tool demo. Production would use SSO with per-reviewer accounts and an audit log of who viewed what.
- **No server-side auto-finalize.** If a candidate closes the tab and never returns, the session shows as *Expired* with no code. A next step would be periodic draft sync so the server can finalize the last draft at the deadline.
- **No rate limiting** on `/start` or `/events`; add per-IP and per-token limits before real use.
- **Telemetry can be suppressed** by a determined candidate (e.g. disabling JavaScript). Missing snapshots are flagged precisely because silence is itself a signal.
- The code is not executed or graded in any language; "score" is integrity only.

## AI usage disclosure

This project was built with **Claude (Anthropic)** in a single chat session, as permitted by the assignment's AI policy. The chat link is shared with the submission.

- **How it was used:** Claude drafted the architecture, server and client code, all three test suites, the walkthrough screenshot script, and this documentation from the assignment brief. It also ran the tests and the browser flows in a sandbox and fixed the bugs listed in [docs/BUG_LOG.md](docs/BUG_LOG.md). In a follow-up in the same chat, Claude implemented the multi-language feature from the requirements list I gave it (language list, Java default, per-language drafts, backend validation and storage, reviewer display, tests and docs), switched the database driver to `node:sqlite` after `better-sqlite3` failed to install on Windows, and wrote the changes into my local copy. It then added live face and phone tracking (on-device detection with the Human library) and a coding-platform style workspace (split screen, test case console, reset, submit confirmation) at my request, and the problem's sample and hidden test cases (an earlier attempt had added a panel where candidates wrote their own test cases; I asked for it to be replaced, since test cases should come with the problem).
- **What I did:** I set up the Git repository under my own account and pushed it to GitHub. I applied the Windows compatibility changes to `package.json`, `server/index.js` and `playwright.config.js` with Claude's guidance, after it pointed out that the original scripts used Unix-only syntax. I asked for the multi-language feature with a written list of requirements, ran the install and test suite on my Windows machine, and reviewed the README, test matrix and bug log.
- **Ownership:** I have read the code and can explain every module, the timing and idempotency design, and the tests.
