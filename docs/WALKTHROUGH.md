# Walkthrough

A visual guide through the candidate flow and the reviewer dashboard. Screenshots come from a real browser run (`npm run build && npm run walkthrough`).

## Candidate flow

### 1. Onboarding and consent (UC-01)
The candidate gives name and email and must tick both monitoring consents. Pressing *Start* with an empty form shows inline errors and sends nothing, so no clock starts.

![Onboarding validation](screenshots/01-onboarding-validation.png)

### 2. Timed workspace (UC-02, UC-03, heartbeat)
After *Start*, the server sets the deadline and returns it with its current time. The 15:00 countdown is corrected for any difference between the candidate's clock and the server's.

The screen is split like a coding platform: the problem on the left, the editor on the right with a test-case console (Sample 0 / Sample 1) underneath and a Reset code button in the toolbar. Submitting asks for confirmation first.

A dropdown above the editor offers **Java (default), Python, C, C++, JavaScript and C#**. Each language starts with starter code that reads the input as described, gets its own syntax highlighting, and keeps its own draft, so switching back and forth never loses work. Switching changes nothing about the session or the timer, and loading starter code is never counted as a paste. Here the candidate answered in Python. The statement includes two sample test cases; the problem's hidden test cases are never shown to the candidate.

The status bar also shows the live camera check ("Face in view", "No face detected", "More than one face", "Phone detected"). It runs on the candidate's device about once a second.

The status bar shows what is being recorded: tab switches, pastes (length only), snapshots (a webcam frame, or a synthetic frame if no camera), and connection state. The draft autosaves locally, so a refresh restores both the code and the true remaining time.

![Workspace](screenshots/02-workspace.png)

Leaving the test (another tab, another window, a reload or another address) is recorded. When the candidate comes back, a warning tells them so and shows how many times they have left:

![Return warning](screenshots/02b-return-warning.png)

### 3. Submission (UC-05)
*Submit solution* locks the editor, flushes queued telemetry, then sends the code with a one-time `submissionId`. A double click sends one request.

![Submitted](screenshots/03-submitted.png)

### 4. Hard expiry with the network down (UC-04)
At 00:00 the editor locks immediately and auto-submit starts. If the server cannot be reached, the answer is cached on the device, an alert explains what is happening, and retries back off (1s, 2s, 4s… up to 30s). The cached answer includes the selected language (C++ here), so the retry stores exactly what was on screen at 00:00. Reconnecting retries at once. The 30-second server grace window means a quick reconnect is recorded as `within_grace`, not late.

![Offline retry alert](screenshots/04-offline-retry-alert.png)

## Reviewer dashboard

### 5. Candidate roster
At `/reviewer` (after entering the reviewer key): every attempt with its status tag (In-Progress / Submitted / Expired), language, integrity score, flagged-event count and flag chips. It can be filtered by status and refreshes every 10 seconds.

![Roster](screenshots/05-reviewer-roster.png)

### 6. Session audit (UC-06)
`/reviewer/sessions/:id` shows the problem's test cases (the two samples plus five hidden edge cases, to check the code against), the language the answer was written in (and how many times the candidate switched), the submission timing (manual/auto, on time / within grace / late), summary flags, highlighted code and a chronological integrity timeline with snapshot thumbnails. Times are shown as offsets from the start; hover for the absolute time.

![Session audit](screenshots/06-session-audit.png)

The audit page shows the flagged-event count beside the totals, and a snapshot gallery under the timeline. Each frame shows its capture time and the session id; frames taken without a camera are labelled **Mock capture**.

### 7. Corrupt telemetry does not break the page (UC-06 edge)
Here two broken rows were written straight into the database: one with unreadable JSON, one with an unknown event type. The page still loads. Each broken row shows as a hatched "Unreadable telemetry event" with the reason, and a low-severity `corrupt_telemetry` flag tells the reviewer the record is incomplete.

![Corrupt telemetry fallback](screenshots/07-corrupt-telemetry-fallback.png)

### Camera evidence
When the camera check confirms a second face, a phone or an empty seat, a snapshot of that moment is taken and marked in red. Any snapshot opens full size (keyboard: ← / →, Esc) and can be downloaded. Here Chrome's fake camera (a test pattern, so no face) triggered a "No face" evidence snapshot:

![Snapshot viewer](screenshots/08-snapshot-viewer.png)

