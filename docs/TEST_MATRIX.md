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

## Multi-language support

| ID | Type | Scenario | Steps | Expected | Coverage | Status |
|---|---|---|---|---|---|---|
| TC-70 | F | Default language | Start an assessment | Dropdown above the editor shows **Java**; editor has Java starter code with highlighting and line numbers | E2E, UNIT:languages | ✅ |
| TC-71 | F | All six languages offered | Open the dropdown | Java, Python, C, C++, JavaScript, C# | E2E, UNIT:languages | ✅ |
| TC-72 | F | Starter code per language | Select each language for the first time | That language's starter code, reading the same `n`, `nums`, `target` input | UNIT:workspace, UNIT:languages, E2E | ✅ |
| TC-73 | F | Highlighting follows the language | Switch Java → Python | Editor `data-language` and highlighted tokens change to Python | E2E | ✅ |
| TC-74 | F | Drafts preserved per language | Edit Java, switch to Python and edit, switch to C#, back to Java, back to Python | Each language shows exactly what was written in it; untouched languages show starter code | E2E, UNIT:workspace | ✅ |
| TC-75 | E | Intentionally cleared draft | Clear the editor, switch away and back | Stays empty (starter code is not re-inserted) | UNIT:workspace | ✅ |
| TC-76 | E | Refresh after switching | Edit Java and C, reload | C still selected, both drafts restored | E2E, UNIT:workspace | ✅ |
| TC-77 | S | Tampered local storage | Saved workspace with `ruby` draft, non-string code, unknown selected language | Unsupported entries dropped; falls back to Java | UNIT:workspace | ✅ |
| TC-78 | F | Switching does not reset the timer | Note the timer, switch languages several times | Countdown keeps running from the server deadline; same session id; one session per email | E2E, INT | ✅ |
| TC-79 | S | Starter code is not a paste | Switch through several languages | `Pastes: 0`; no `clipboard_paste` events; no flags | E2E | ✅ |
| TC-80 | F | Language switches visible to reviewer | Switch languages, submit | Timeline shows "Switched language: A → B" rows; stats count switches; never flagged | E2E, INT | ✅ |
| TC-81 | F | Manual submission stores language | Submit in each of the six languages | API returns and stores the language; reviewer shows it and highlights with that grammar | INT (×6), E2E | ✅ |
| TC-82 | F | Auto-submission stores language | Select C++, let the clock hit 00:00 (offline, then reconnect) | Stored with `language: cpp`, `reason: auto` | E2E, INT | ✅ |
| TC-83 | E | Offline retry after refresh keeps the captured language | Cached C payload, refresh, candidate now on Java | Retry sends the cached C code and language, not the current selection | UNIT:submitter | ✅ |
| TC-84 | S | Language validation | Submit with missing, `ruby`, `Java`, `C++`, `7` | 400 with a `language` error; session stays open; a valid retry succeeds | INT | ✅ |
| TC-85 | S | Invalid `language_change` telemetry | `to: kotlin`, `from === to`, labels instead of ids | Rejected by index; valid events in the batch stored | INT, UNIT:events | ✅ |
| TC-86 | F | Dropdown locked | Time runs out / answer submitted | Dropdown and editor disabled | E2E (expiry) | ✅ |
| TC-87 | F | Idempotent replay keeps language | Same `submissionId` twice, then a new one in another language | 200 replay with the first language; 409 for the new one | INT | ✅ |
| TC-88 | E | Upgrade of an existing database | Open a database created without `language` | Column added once; old rows kept, read as JavaScript | INT:migration | ✅ |
| TC-89 | F | Auto-indent | Python: type `def f(x):`, Enter, type immediately | Next line indented 4 spaces; characters stay in typed order | E2E, UNIT:workspace | ✅ |
| TC-90 | F | Long line / scroll alignment | Type a line wider than the editor and scroll | Highlighted text, caret and line numbers stay aligned | — | 🔲 Manual |

## Problem test cases

| ID | Type | Scenario | Steps | Expected | Coverage | Status |
|---|---|---|---|---|---|---|
| TC-91 | F | Samples shown to the candidate | Start an assessment | Statement shows Sample 1 and Sample 2 with input, output and explanation | E2E, INT | ✅ |
| TC-92 | S | Hidden cases never reach the candidate | Inspect `/start` and `/current` responses and the page text | No hidden inputs, no "hidden" wording, no `testCases` field | INT, E2E | ✅ |
| TC-93 | F | Reviewer sees all cases | Open a session audit | "Problem test cases" table: 2 Sample + 5 Hidden, with input, expected output and what each checks | E2E, INT | ✅ |
| TC-94 | F | Test data is correct | Run the unit suite | Each case matches the input format and constraints, has exactly one answer, and it equals the expected output | UNIT:problemTests | ✅ |
| TC-95 | F | Roster stays light | List sessions | Roster rows do not include the test cases | INT | ✅ |
| TC-96 | F | Same tests for every language | Switch languages | Samples unchanged; reviewer table unchanged | E2E (languages), INT | ✅ |

## Live camera tracking

| ID | Type | Scenario | Steps | Expected | Coverage | Status |
|---|---|---|---|---|---|---|
| TC-101 | F | Detector runs on real video | Start with a camera (fake device in E2E) | Models load from `/models`; status bar leaves "starting"; webcam snapshots | E2E | ✅ |
| TC-102 | F | No face | Leave the camera view for over 2s | "No face detected" for the candidate; "No face on camera" on the reviewer timeline | E2E (fake camera), UNIT:cameraTracker | ✅ |
| TC-103 | F | Face missing >30s | Stay out of view 31s in total | `face_not_visible` (medium); exactly 30s is not flagged | UNIT:flags | ✅ |
| TC-104 | F | Second person | Two faces in view for 1.5s | "More than one face"; `multiple_faces` (high) with the count | UNIT:cameraTracker, UNIT:flags, INT; real group image checked once by hand | ✅ |
| TC-105 | F | Phone in view | Hold a phone up to the camera for 1s | "Phone detected"; `phone_detected` (high) with confidence | UNIT:cameraTracker, UNIT:flags, INT | ✅ logic / 🔲 manual with a real phone |
| TC-106 | E | Blink / hand passes lens / one-frame misdetection | One frame with 0 faces or a phone | No event | UNIT:cameraTracker | ✅ |
| TC-107 | E | No camera or permission denied | Deny camera access | "Camera check unavailable" shown; `camera_tracking_unavailable` (low); assessment continues | E2E, UNIT:cameraTracker, INT | ✅ |
| TC-108 | S | Tampered camera events | Send `present` with count 2, unknown status, count 500 | Rejected by index | INT, UNIT:events | ✅ |
| TC-109 | F | Tracking stops after submit / expiry | Submit | No further camera events (session also rejects them with 409) | INT (session_closed) | ✅ |
| TC-110 | E | Return from another tab | Hide the tab for a minute, come back | Queued events sent when hidden; fresh snapshot on return | — | 🔲 Manual |
| TC-111 | E | Poor lighting / phone half out of frame | Real camera in a dim room | May be missed: documented limitation | — | 🔲 Manual |

## Workspace UI

| ID | Type | Scenario | Steps | Expected | Coverage | Status |
|---|---|---|---|---|---|---|
| TC-120 | F | Confirm before submit | Click Submit | Dialog names the language and warns it's one-time; nothing sent yet | E2E | ✅ |
| TC-121 | F | Back out of submit | "Keep working", or Escape | Dialog closes; editor still editable; session still in progress | E2E | ✅ |
| TC-122 | E | Double-click Submit | Double-click | Exactly one dialog; one submission after confirming | E2E | ✅ |
| TC-123 | E | Click outside the dialog | Click the backdrop | Dialog stays open (BUG-13) | E2E | ✅ |
| TC-124 | F | Reset code | Edit Python, Reset once, then twice | First click only arms it; second restores Python starter code; Java draft untouched; no paste counted | E2E, UNIT:workspace | ✅ |
| TC-125 | F | Test case console | Switch Sample 0 / Sample 1 tabs | Input and expected output shown; "not run here" note; no hidden data | E2E | ✅ |
| TC-126 | F | Save indicator | Type in the editor | "Draft saved on this device" | E2E | ✅ |
| TC-127 | E | Laptop screen 1366×768 | Open the workspace | Problem, editor, console and Submit visible without page scrolling | Screenshot check | ✅ |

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

## Integrity telemetry fixes (BUG-14, BUG-15)

| ID | Type | Scenario | Steps | Expected | Coverage | Status |
|---|---|---|---|---|---|---|
| TC-128 | F | Return warning | Leave the tab, come back | "You left the assessment" dialog with the running count; "flagged" from the 4th time | E2E | ✅ |
| TC-129 | F | Exact verification scenario | 4 switches, 150-char paste, wait 65 s, submit, open reviewer | Reviewer: 4 switches, 1 paste over 100 chars, `excessive_tab_switches` and `large_paste` flags, flagged count ≥ 2, ≥ 3 gallery snapshots labelled Mock capture | E2E | ✅ |
| TC-130 | E | Reload mid-test | Reload the assessment page | One `integrity_blur`/`integrity_focus` pair with reason `navigation`; counts as 1 switch; warning shown | E2E | ✅ |
| TC-131 | E | Leaving by address | Go to `/reviewer`, come back to `/assessment` | Pair recorded; no Reviewer link shown during the test | E2E | ✅ |
| TC-132 | E | Navigation reason | Send blur/focus with `reason: navigation` | Accepted and kept; unknown reasons still become `window` | UNIT:events | ✅ |
| TC-133 | E | Leaving counts toward the flag | 4 navigation pairs | 4 switches, `excessive_tab_switches` | INT | ✅ |
| TC-134 | E | Unsent events at submit | Submit with `events` | Stored before finalizing; reviewer stats and flags include them | INT | ✅ |
| TC-135 | E | Replay with events | Same `submissionId` twice with the same events | Same response body; no duplicate events | INT | ✅ |
| TC-136 | E | Event already uploaded and re-sent at submit | Upload a blur, submit with it again | Counted once | INT | ✅ |
| TC-137 | E | Malformed `events` on submit | `events: "nope"` | `400`; session stays open and can still be submitted | INT | ✅ |
| TC-138 | E | Snapshot from another session | Snapshot stamped with a different session id | Rejected; nothing stored against this session | UNIT:events, INT | ✅ |
| TC-139 | E | Unload payload size | Thousands of queued events at unload | Unload request stays under the keepalive limit; snapshots wait for the next load; nothing removed from the queue | UNIT:client-telemetry | ✅ |
| TC-140 | E | Submit payload | Submit with unsent events | Events included in the payload and kept for retries | UNIT:submitter | ✅ |
| TC-141 | E | Real tab switch in a desktop browser | Switch to another tab with Ctrl+Tab and back | Warning shown; switch counted | Manual (synthetic events in E2E; real switching can't be driven headless) | ⬜ manual |

## Camera evidence and accessible snapshots

| ID | Type | Scenario | Steps | Expected | Coverage | Status |
|---|---|---|---|---|---|---|
| TC-142 | F | Second face on camera | Two faces for 1.5 s | `face_status: multiple` event, `multiple_faces` high flag, evidence snapshot with `trigger: multiple_faces` and face count, warning dialog for the candidate | UNIT:cameraTracker, INT | ✅ |
| TC-143 | F | Phone on camera | Phone seen for 1 s | `phone_detected` flag, evidence snapshot, warning dialog | UNIT:cameraTracker, UNIT:flags | ✅ |
| TC-144 | F | No face (real detector) | Fake camera with no face | Evidence snapshot with `trigger: face_missing`, `faces: 0`; reviewer gallery shows "No face" | E2E (fake camera) | ✅ |
| TC-145 | E | Evidence rate limit | Same problem repeatedly | At most one evidence snapshot per kind every 10 s; kinds limited separately | UNIT:cameraTracker | ✅ |
| TC-146 | E | Flagged events from the camera | 2 extra-face episodes + 1 phone | Flagged events = 3 | UNIT:flags | ✅ |
| TC-147 | E | Short vs long face absence | 9 s and 10 s without a face | 9 s: not a flagged event; 10 s: one | UNIT:flags | ✅ |
| TC-148 | E | Tampered snapshot details | Unknown trigger, negative or fractional face count | Dropped by the server | UNIT:events | ✅ |
| TC-149 | F | Snapshot viewer | Click a gallery or timeline thumbnail | Full-size image, "Snapshot n of N", caption, Download named `snapshot-<session>-NN.jpg` | E2E | ✅ |
| TC-150 | F | Viewer by keyboard | Tab to a thumbnail, Enter, →, Esc | Opens, moves to the next snapshot, closes; focus returns to the thumbnail | E2E | ✅ |
| TC-151 | F | Evidence-only filter | Tick "Show only these" | Only evidence snapshots shown | E2E | ✅ |
| TC-152 | F | Roster snapshot link | Click the snapshot count | Opens the attempt scrolled to the gallery | Manual | ✅ |
| TC-153 | E | Upload size with larger snapshots | Backlog of large snapshots after a network drop | Split into requests under the 2 MB limit; nothing dropped | UNIT:client-telemetry | ✅ |
| TC-154 | E | Two real people in front of a real webcam | Sit a second person beside the candidate | Warning dialog, "More than one face" status, red evidence snapshot | Manual (no real faces are used in automated tests) | ⬜ manual |

## Question bank

| ID | Type | Scenario | Steps | Expected | Coverage | Status |
|---|---|---|---|---|---|---|
| TC-160 | F | Fresh database | Open Questions | Built-in Two Sum, on, 15 min | INT | ✅ |
| TC-161 | F | Add a question | Fill the form, 1 sample + 2 hidden, 10 min | Listed with "10 min", "1 sample, 2 hidden" | E2E, INT | ✅ |
| TC-162 | E | Empty or invalid form | Save with blanks, bad time limit, no sample | Field errors in the form and from the server; nothing saved | E2E, INT, UNIT:questions | ✅ |
| TC-163 | F | Candidate gets an added question | Only the new question on; start | Its title, statement, samples and "10 minutes"; timer starts at 10:00; hidden cases never sent | E2E, INT | ✅ |
| TC-164 | F | Random pick | Two questions on | Either can be given (pick is injectable in tests) | INT | ✅ |
| TC-165 | F | Reviewer sees the question | Open the attempt | Roster "Question" column; audit shows title, time limit, sample and hidden cases | E2E, INT | ✅ |
| TC-166 | E | Edit after use | Edit a question someone already got | Their attempt (candidate and reviewer views) keeps the old version; new attempts get the new one | INT, E2E | ✅ |
| TC-167 | E | Delete | Delete unused / used question | Unused: removed. Used: no Delete button, API 409 | E2E, INT | ✅ |
| TC-168 | E | Every question off | Switch all off; candidate presses Start | Reviewer warning; candidate told no question is available (503) | E2E, INT | ✅ |
| TC-169 | E | No reviewer key | Question endpoints without the key | 401 | INT | ✅ |
| TC-170 | E | Existing database | Database from before the bank | `questions` table and `question_json` column added; old attempts show the built-in question | Migration (additive), INT | ✅ |

