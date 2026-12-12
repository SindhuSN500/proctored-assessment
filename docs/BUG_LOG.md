# Bug and Edge-Case Log

Issues found while building and testing, with root cause and mitigation. Each one has a test guarding it now.

---

### BUG-01: Every telemetry batch was rejected with 409 `session_closed`

- **Found by:** the first curl smoke test of the API.
- **Symptom:** a brand-new session rejected its first `/events` call as if it were closed.
- **Root cause:** `isOpen()` in `shared/timing.js` read `graceMs` from its first argument, but the service passed the session object, which has no `graceMs`. `expiresAt + undefined` is `NaN`, and `now <= NaN` is always `false`, so every session looked closed. JavaScript returned a wrong value instead of failing loudly.
- **Fix:** changed the signature to `isOpen(session, nowMs, graceMs)` to match `effectiveStatus()`, so both status helpers take the grace window the same way.
- **Guarded by:** `timing.test.js › effectiveStatus / isOpen`, `api.test.js › still accepts telemetry inside the grace window, not after`.
- **Lesson:** pure helpers that mix "entity" fields and "config" values in one object are easy to call wrong. Config now goes in its own argument.

### BUG-02: Reviewer dashboard would re-fetch in an endless loop

- **Found by:** code review of the reviewer pages before the first browser run.
- **Symptom (would-be):** the roster page sends `GET /api/reviewer/sessions` on every render, forever.
- **Root cause:** `useReviewerKey()` returned new `save`/`clear` functions on every render. `load` was a `useCallback` that depended on `clear`, and the polling `useEffect` depended on `load`. Each response re-rendered the page, made a new `clear`, a new `load`, re-ran the effect and fetched again.
- **Fix:** wrapped `save` and `clear` in `useCallback` with empty dependencies so their identity is stable.
- **Guarded by:** E2E `reviewer roster polls on an interval…` counts roster requests over 3 seconds (1 observed; the page polls every 10s).
- **Lesson:** any function returned from a custom hook that consumers might list as an effect dependency must be memoized.

### BUG-03: "Retry now" left the original auto-submit promise hanging

- **Found by:** writing `submitter.test.js › retryNow skips the wait and resolves the original promise`.
- **Symptom:** after a network failure, pressing *Retry now* (or the browser firing `online`) sent the submission, but the promise returned by the first `submit()` never resolved. Code awaiting it would hang.
- **Root cause:** the retry was scheduled as `setTimeout(() => resolve(attemptOnce()))`. `retryNow()` cancelled that timeout and started a *new* attempt, so the original `resolve` was never called.
- **Fix:** the pending retry is stored as a `runRetry` closure that owns `resolve`. Both the timer and `retryNow()` call that same closure, so whichever happens first settles the original promise.
- **Guarded by:** `submitter.test.js` (retry + retryNow cases), E2E `UC-04 network drop at 00:00`.

### EDGE-04: Re-starting with the same email would reset the 15-minute clock

- **Found by:** thinking through "refresh the page mid-test" in the test matrix.
- **Risk:** a candidate could clear storage (or open an incognito window), start again with the same email, and get a fresh 15 minutes plus a clean telemetry record.
- **Root cause:** `/start` created a new session unconditionally.
- **Mitigation:** `/start` returns `409 active_session_exists` while an open session (not submitted, inside deadline + grace) exists for that email (case-insensitive). Normal refreshes resume via the stored token and `GET /api/sessions/current`, and the reviewer sees a `session_resumed` event.
- **Guarded by:** `api.test.js › refuses a second open attempt…` and `…allows a new attempt once the previous one has closed`.
- **Trade-off:** a candidate who loses the token mid-test must wait for the deadline or contact the reviewer. That is the safer default for an integrity tool.

### EDGE-05: One tab switch could be counted twice

- **Found by:** reading browser event behaviour while designing UC-02.
- **Risk:** switching tabs fires both `visibilitychange` and `window.blur` (order varies by browser); alt-tabbing fires only `blur`. Logging each listener separately would double-count switches, and rapid switching could produce overlapping or same-millisecond pairs.
- **Mitigation:** `createFocusTracker` is a two-state machine (focused/blurred). It emits only on a real state change, and timestamps are forced to strictly increase (`max(now, last + 1)`). The server pairs blur→focus defensively too, ignoring duplicate blurs.
- **Guarded by:** `client-telemetry.test.js › emits strictly alternating…` (50 rapid switches on a frozen clock), E2E `UC-02 rapid switching`.

### EDGE-06: Webcam permission prompt can stay pending forever

- **Found by:** headless browser runs during E2E setup.
- **Risk:** `getUserMedia()` never settles in some environments (prompt ignored, kiosk, headless). Code awaiting it would never switch to synthetic frames.
- **Mitigation:** `openWebcam()` races the permission request against a timeout and returns `null` on denial, error or timeout. Snapshot capture runs on its own timer either way and falls back to a synthetic canvas frame.
- **Guarded by:** all E2E runs (headless, no camera) capture synthetic snapshots.

### TEST-07: A unit test asserted a flag that its own data could not trigger

- **Found by:** reviewing `flags.test.js` before the first run.
- **Root cause:** the `long_absence` case blurred at 10s and submitted at 60s (50s away), below the 60s threshold, while asserting the flag fired.
- **Fix:** extended the session to 120s (110s away) and asserted the exact `awayMs`.
- **Lesson:** boundary tests should assert the measured value, not just the flag, so a wrong fixture is obvious.

### BUG-08: Fast typing right after Enter or Tab put characters in the wrong place

- **Found by:** the browser check of the new auto-indent. Typing `def f(x):`, Enter, `return x` produced `eturn xr`.
- **Root cause:** after inserting the newline and indent, the editor restored the caret in `requestAnimationFrame`. React had already written the new value, which moved the caret to the end. A keystroke arriving before the next frame was inserted there, and then the delayed caret update moved the caret back in front of it. The original Tab handler had the same latent bug; it just rarely showed with single spaces.
- **Fix:** the new caret position is stored in a ref and applied in `useLayoutEffect`, which runs synchronously after React updates the textarea and before the browser handles the next key.
- **Guarded by:** E2E `editor auto-indents with the language indent and keeps fast typing in order`; the indentation rules themselves are pure functions in `client/src/lib/editorKeys.js` with unit tests.

### BUG-09: `npm install` failed on Windows without C++ build tools

- **Found by:** running the project on a Windows laptop with Node 22.20.
- **Symptom:** `better-sqlite3` found no prebuilt binary, tried to compile from source with `node-gyp`, and failed with "Could not find any Visual Studio installation to use".
- **Root cause:** a native database driver makes every reviewer's machine need a matching prebuilt binary or a full C++ toolchain.
- **Fix:** switched to Node's built-in `node:sqlite` (`DatabaseSync`, Node 22.13+). The API is close enough that only `server/db/` changed: transactions are now a small `transaction(db, fn)` helper using `BEGIN/COMMIT/ROLLBACK`. Node prints an `ExperimentalWarning` for `node:sqlite`; it is harmless.
- **Guarded by:** the whole integration suite runs on the new driver; `engines.node` is `>=22.13`.

### BUG-10: API reported "listening" when its port was already taken

- **Found by:** running `npm run dev` on Windows while an earlier server was still running. The log showed `API listening on http://localhost:3001` immediately followed by `Completed running 'server/index.js'`.
- **Root cause:** Express 5 changed `app.listen`: a listen error such as `EADDRINUSE` is passed to the callback instead of being thrown. The callback ignored its argument, logged success, and the process exited cleanly with nothing listening.
- **Fix:** `server/index.js` checks the callback's error, prints a clear "Port 3001 is already in use" message and exits with code 1.
- **Guarded by:** manual check: start two servers on the same port; the second now fails loudly.

### EDGE-11: Few or no snapshots while the candidate is on another tab

- **Found by:** reviewing an in-progress attempt while it was open in another tab of the same browser. The reviewer saw "Missing snapshots" and "Long absence".
- **Root cause:** snapshots and uploads run on timers in the candidate's tab, and browsers throttle timers in background tabs (Chrome to about once a minute, less after a while). Events captured meanwhile also wait in the local queue until the next flush.
- **Mitigation:** the queue is flushed the moment the tab is hidden, and a fresh snapshot is taken (and sent) as soon as the candidate returns. The gap itself is real evidence, so it stays visible as `long_absence` / `missing_snapshots` rather than being hidden.
- **Guarded by:** manual check (TC-110); the throttling itself can't be reproduced reliably in headless tests.

### TEST-12: A browser test assumed it ran first

- **Found by:** adding `tests/e2e/camera-tracking.spec.js`, which sorts before the existing spec file.
- **Root cause:** the onboarding test asserted the database had **zero** sessions, which only held when nothing had run before it.
- **Fix:** it now compares the session count before and after the blocked attempt.

### BUG-13: Double-clicking Submit opened and immediately closed the confirmation

- **Found by:** the existing double-submit browser test, after adding the HackerRank-style "Submit your solution?" dialog.
- **Root cause:** the first click opened the dialog; the second click of the double-click landed on the dimmed backdrop now covering the button, and the backdrop closed the dialog on click. A double-click did nothing.
- **Fix:** the dialog only closes with "Keep working" or Escape, never on a backdrop click. Focus starts on "Keep working", so a stray Enter doesn't submit either.
- **Guarded by:** E2E double-click test (expects exactly one dialog), and a test that clicks outside the dialog and expects it to stay open.

### BUG-14: Leaving the assessment page was never counted as leaving

- **Found by:** a real attempt that showed 0 tab switches and 0 flags on the reviewer page. Its stored events were 7 snapshots, 5 face-status changes and 2 `session_resumed` events, with no blur, focus or paste events at all.
- **Root cause:** leaving the page itself (the header's Reviewer link, a reload, closing the tab, typing another address) unloads the app, so the window `blur` / `visibilitychange` listeners never fire. The only trace was `session_resumed` on the way back, which the flag rules don't count.
- **Fix:** when the page is hidden for good (`pagehide`) or the assessment unmounts while the test is open, a `navigation` blur is recorded and sent with a `keepalive` request; a marker in local storage makes the next load record the matching focus, so the pair is clean. The header shows no links during the test. A "You left the assessment" warning appears on every return.
- **Guarded by:** TC-128, TC-130, TC-131, TC-132, TC-133.
- **Also found:** the attempt had no pastes because the submitted code was the unchanged starter code, so 0 pastes was correct. Snapshots were stored and visible, but only inside the timeline; they now also have a gallery.

### BUG-15: Telemetry still queued at submit could be lost

- **Found by:** reviewing the submit path while investigating BUG-14.
- **Root cause:** submit waited at most 3 seconds for the queue to drain, then finalized. On a slow network, anything still queued was then rejected with `409 session_closed` and dropped.
- **Fix:** the submission carries whatever is still queued (`events`, up to 200), and the server validates and stores it, de-duplicated by event id, *before* finalizing. A retry or replay with the same `submissionId` stores nothing twice and returns the same body. Snapshots are also stamped with the session id, and the server rejects a snapshot stamped for a different session.
- **Guarded by:** TC-134 to TC-140.

### BUG-16: A backlog of larger snapshots could exceed the upload size limit

- **Found by:** reviewing the upload path when snapshots were made 320×240 (so reviewers can see who is on camera).
- **Root cause:** the queue sent up to 50 events per request regardless of size. After a long network drop, 50 larger snapshots could pass the server's 2 MB request limit, and every retry of that batch would fail the same way.
- **Fix:** each request is limited to 1.5 MB as well as 50 events (always at least one event). Events sent with a submission are limited the same way, with snapshots last.
- **Guarded by:** TC-153.

### BUG-17: The Submit button became invisible

- **Found by:** a manual run on a laptop: "There's no submission button."
- **Root cause:** the question-bank update added a generic `.actions button { background: none }` style for the Edit/Delete buttons. The workspace's submit row also uses `.actions`, so the blue Submit button lost its background and showed white text on white. Browser tests still passed because a click works whatever the colours.
- **Fix:** the Questions page uses its own `.question-actions` class.
- **Guarded by:** the workspace browser test now checks that the Submit button has a background distinct from its text and is on screen.

---

To check that the tests protect these fixes, two were deliberately broken during development: changing the tab-switch rule from `>` to `>=`, and making submit replay any `submissionId`. Four tests failed, then passed again once the code was restored. The same check was done for the multi-language change: removing `language` from the cached submission payload made the submitter test fail.
