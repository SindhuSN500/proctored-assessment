# Test Case Matrix

**Type:** F = functional, S = security / integrity, E = edge / resilience.
**Coverage:** where the case is automated. `INT` = `tests/integration/api.test.js`, `UNIT:<file>` = `tests/unit/<file>.test.js`, `E2E` = `tests/e2e/*.spec.js`.
**Status:** ✅ = passing in the automated suite. 🔲 = manual case, to be run on a real browser/device before release (steps given).

## Candidate flow

| ID | UC | Type | Scenario | Steps | Expected | Coverage | Status |
|---|---|---|---|---|---|---|---|
| TC-01 | UC-01 | F | Valid onboarding | Enter name + email, tick both consents, Start | Workspace opens, timer shows 15:00 counting down, question visible | E2E, INT | ✅ |
| TC-02 | UC-01 | E | Empty name and email | Click Start with an empty form | Inline errors for name, email, consent; URL unchanged; no session row created | E2E, INT, UNIT:client-telemetry | ✅ |
| TC-03 | UC-01 | E | Whitespace-only name | Name = "   " | 400 `name` error, no clock started | INT, UNIT:client-telemetry | ✅ |
| TC-04 | UC-01 | E | Malformed email | `ana@`, `not-an-email` | Inline error; API 400 if bypassed | INT, UNIT:client-telemetry | ✅ |
| TC-05 | UC-01 | S | Consent bypass | POST `/start` with `consent: {webcam: "yes", screen: 1}` | 400: consent must be literal `true` | INT | ✅ |
| TC-06 | UC-01 | S | Restart to reset timer | Start, then start again with same email (different case) | 409 `active_session_exists`; new attempt allowed only after the first closes | INT | ✅ |
| TC-07 | UC-02 | F | Leave and return | Switch tab, come back | One `integrity_blur` then one `integrity_focus`; counter +1; away interval on reviewer | E2E, INT | ✅ |
| TC-08 | UC-02 | E | Rapid switching with duplicate browser signals | 6 rapid switches, each firing blur twice | Exactly 12 strictly alternating events, strictly increasing timestamps, no client error | E2E, UNIT:client-telemetry | ✅ |
| TC-09 | UC-02 | F | >3 switches flag | 4 switches vs 3 switches | Flag only at 4 (`> 3`) | UNIT:flags, INT | ✅ |
| TC-10 | UC-02 | E | Never returns to tab | Blur, then submit/expire while away | Open interval counted to session end; `long_absence` if > 60s | UNIT:flags | ✅ |
| TC-11 | UC-03 | F | Paste into editor | Paste 150 chars | `clipboard_paste` with `length: 150`; content never sent | E2E, INT | ✅ |
| TC-12 | UC-03 | E | Zero-length paste | Paste empty clipboard | Event logged with `length: 0`; no exception | UNIT:client-telemetry, INT | ✅ |
| TC-13 | UC-03 | E | Clipboard read denied | `getData` throws `NotAllowedError` | Event logged with `readable: false`; no exception | UNIT:client-telemetry | ✅ |
| TC-14 | UC-03 | F | Large paste flag | 100 vs 101 chars | Flag only at 101 (`> 100`) | UNIT:flags | ✅ |
| TC-15 | — | F | Snapshot heartbeat | Stay on page | First frame at ~1.5s, then every 30s; thumbnail shown; reviewer timeline shows images | E2E | ✅ |
| TC-16 | — | E | Webcam denied / absent | Deny camera permission | Synthetic canvas frames continue; assessment not blocked | E2E (headless has no camera) | ✅ |
| TC-17 | — | E | Webcam granted | Allow camera in a real browser | Live preview, `source: webcam` snapshots | — | 🔲 Run in Chrome with a camera |
| TC-18 | UC-04 | F | Timer hits 00:00 | Wait out the clock | Editor disabled immediately, auto-submit with `reason: auto`, "submitted automatically" page | E2E | ✅ |
| TC-19 | UC-04 | E | Offline at 00:00 | Go offline before expiry | Retry alert, payload in localStorage, exponential backoff; reconnect sends it; `within_grace` timing | E2E, UNIT:submitter | ✅ |
| TC-20 | UC-04 | E | Refresh while a cached submission is pending | Offline at 00:00, reload, reconnect | Pending payload found on load and re-sent with the same `submissionId` | UNIT:submitter | ✅ |
| TC-21 | UC-04 | S | Client clock tampering | Move OS clock 10 min back | Countdown unchanged (server offset correction); deadline enforced server-side | UNIT:timing, INT | ✅ |
| TC-22 | UC-04 | S | Forged submit timestamps | POST submit with `submittedAt`, `late:false` | Ignored; server time used; late flag still applied | INT | ✅ |
| TC-23 | UC-04 | F | Submit boundaries | Submit at 14:00, +10s after deadline, +60s after | `on_time`, `within_grace`, `late` (+ flag) | INT, UNIT:timing | ✅ |
| TC-24 | UC-04 | F | Abandoned session | Start, never submit | `In-Progress` until deadline + 30s, then `Expired` | INT | ✅ |
| TC-25 | UC-05 | F | Double click Submit | Double-click | One request; button disabled; done page | E2E, UNIT:submitter | ✅ |
| TC-26 | UC-05 | F | Retry after lost response | Same `submissionId` twice | 201 then 200 with `Idempotent-Replayed: true`, identical body | INT | ✅ |
| TC-27 | UC-05 | S | Second, different submission | New `submissionId` after submit (also after deadline) | 409 `already_submitted`; original code kept | INT | ✅ |
| TC-28 | UC-05 | S | Concurrent submits | 8 parallel submits | Exactly one 201, seven 409; one stored submission | INT | ✅ |
| TC-29 | — | E | Refresh mid-test | Reload at ~14:57 | Same deadline (no fresh 15:00), draft restored, `session_resumed` logged for reviewer | E2E, INT | ✅ |
| TC-30 | — | E | Offline mid-test (not at expiry) | Go offline for 1 min, keep typing, come back | Events queue locally and flush on reconnect with no duplicates | UNIT:client-telemetry, INT (dedupe) | ✅ |
| TC-31 | — | E | Second tab with the same session | Open `/assessment` in two tabs | Both show the same server deadline; switching between them logs blur/focus; one submit wins | — | 🔲 Manual |
| TC-32 | — | E | localStorage unavailable | Safari private mode / storage disabled | App still works with an in-memory fallback (no persistence across refresh) | — | 🔲 Manual |
| TC-33 | — | E | Mobile viewport | Run on a phone-width screen | Panes stack vertically; timer and submit visible | — | 🔲 Manual |

## Server and security

| ID | Type | Scenario | Expected | Coverage | Status |
|---|---|---|---|---|---|
| TC-40 | S | No / wrong / unknown bearer token on candidate endpoints | 401 | INT | ✅ |
| TC-41 | S | Reviewer endpoints without key, with wrong key, with a candidate token | 401 (constant-time comparison) | INT | ✅ |
| TC-42 | S | Token storage | Only SHA-256 hash in DB | INT | ✅ |
| TC-43 | S | Payload tampering: unknown event type, negative/fractional length, extra fields (`pastedText`, `isAdmin`) | Invalid events rejected by index, valid ones stored, extra fields stripped | INT, UNIT:events | ✅ |
| TC-44 | S | Snapshot is not an image (`javascript:` URL) or > 80 KB | Rejected | UNIT:events | ✅ |
| TC-45 | S | XSS in submitted code (`</code><script>`) | Rendered as text: highlight.js escapes input, prompt rendering uses no innerHTML. Also checked with an XSS candidate *name* | Manual (scripted browser check) | ✅ |
| TC-46 | E | Malformed JSON body | 400 `malformed_json` | INT | ✅ |
| TC-47 | E | Batch > 200 events, code > 100k chars | 413 | INT | ✅ |
| TC-48 | E | Duplicate event ids (client retry) | Stored once; response reports duplicates | INT | ✅ |
| TC-49 | F | Telemetry after submit / after grace | 409 `session_closed`; client queue closes itself | INT, UNIT:client-telemetry | ✅ |
| TC-50 | E | Client clock far from server clock | `clock_skew` flag | UNIT:flags | ✅ |
| TC-51 | S | Rate limiting / brute force on `/start` | Not implemented (documented limitation) | — | 🔲 Out of scope |

## Reviewer

| ID | UC | Type | Scenario | Expected | Coverage | Status |
|---|---|---|---|---|---|---|
| TC-60 | UC-06 | F | Roster | Name, email, status tag (In-Progress / Submitted / Expired), score, flagged count, flag chips, status filter | E2E, INT | ✅ |
| TC-61 | UC-06 | F | Session audit | Highlighted code, chronological timeline with blur/focus/paste/snapshot, summary flags, stats | E2E, INT | ✅ |
| TC-62 | UC-06 | E | Corrupt stored telemetry (bad JSON, unknown type) | Page loads; hatched "Unreadable telemetry event" rows; `corrupt_telemetry` flag | INT, UNIT:events, screenshot 07 | ✅ |
| TC-63 | UC-06 | E | Session with no events / no code | "No telemetry recorded" and "No code was submitted" placeholders | Manual (scripted browser check) | ✅ |
| TC-64 | UC-06 | E | Unknown session id | "Session not found" message, API 404 | INT | ✅ |
| TC-65 | UC-06 | E | Wrong reviewer key stored in browser | Key cleared, prompt shown again with "not accepted" message | Manual (scripted browser check) | ✅ |
