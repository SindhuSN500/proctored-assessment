// Single source of truth for rules shared by the browser client and the API.
// Keeping these in one module means the client timer, the server deadline and
// the reviewer flags can never silently disagree.

export const ASSESSMENT_DURATION_MS = 15 * 60 * 1000;
export const SUBMISSION_GRACE_MS = 30 * 1000; // network slack for auto-submit at 00:00
export const SNAPSHOT_INTERVAL_MS = 30 * 1000;

export const EVENT_TYPES = Object.freeze({
  BLUR: 'integrity_blur',
  FOCUS: 'integrity_focus',
  PASTE: 'clipboard_paste',
  SNAPSHOT: 'snapshot_capture',
  RESUMED: 'session_resumed',
  LANGUAGE: 'language_change',
  FACE: 'face_status', // camera: how many faces are visible
  PHONE: 'phone_status', // camera: a mobile phone came into or left view
});
export const KNOWN_EVENT_TYPES = new Set(Object.values(EVENT_TYPES));

export const SESSION_STATUS = Object.freeze({
  IN_PROGRESS: 'in_progress',
  SUBMITTED: 'submitted',
  EXPIRED: 'expired',
});

export const SUBMISSION_TIMING = Object.freeze({
  ON_TIME: 'on_time',
  WITHIN_GRACE: 'within_grace',
  LATE: 'late',
});

// Live camera tracking (runs in the candidate's browser; only statuses are sent).
export const FACE_STATUS = Object.freeze({
  PRESENT: 'present', // exactly one face
  MISSING: 'missing', // no face
  MULTIPLE: 'multiple', // more than one face
  UNAVAILABLE: 'unavailable', // no camera, or the detector could not start
});
export const PHONE_STATUS = Object.freeze({ VISIBLE: 'visible', GONE: 'gone' });
export const CAMERA_TRACKING = Object.freeze({
  CHECK_INTERVAL_MS: 1000, // pause between analyses of the live video
  // A status must hold this long before it is reported, so a blink or a
  // one-frame misdetection does not create an event.
  CONFIRM_MS: { missing: 2000, multiple: 1500, present: 1000, phoneVisible: 1000, phoneGone: 2000 },
  FACE_MIN_CONFIDENCE: 0.5,
  PHONE_MIN_CONFIDENCE: 0.4,
  // A snapshot is taken the moment a camera problem is confirmed (evidence),
  // at most once per kind of problem in this window.
  EVIDENCE_MIN_GAP_MS: 10_000,
});

/** Why an evidence snapshot was taken (stored as snapshot data.trigger). */
export const SNAPSHOT_TRIGGERS = Object.freeze({
  MULTIPLE_FACES: 'multiple_faces',
  PHONE: 'phone_detected',
  NO_FACE: 'face_missing',
  RETURNED: 'returned', // taken when the candidate came back to the tab
});

// Reviewer heuristics (spec section 2, "Summary flags").
export const FLAG_THRESHOLDS = Object.freeze({
  MAX_TAB_SWITCHES: 3, // more than this is flagged
  FACE_MISSING_EVENT_MS: 10_000, // one stretch without a face this long counts as a flagged event
  LARGE_PASTE_CHARS: 100, // more than this is flagged
  CLOCK_SKEW_MS: 2 * 60 * 1000, // client vs server timestamp disagreement
  LONG_ABSENCE_MS: 60 * 1000, // total time away from the tab
  FACE_MISSING_MS: 30 * 1000, // total time with no face in view
});

export const LIMITS = Object.freeze({
  NAME_MAX: 100,
  EMAIL_MAX: 254,
  CODE_MAX_CHARS: 100_000,
  EVENTS_PER_BATCH: 200,
  SNAPSHOT_MAX_CHARS: 80_000, // ~60 KB JPEG as a data URL
});

// The problem is language-independent: candidates read stdin and write stdout
// in whichever supported language they pick (see shared/languages.js).
export const QUESTION = Object.freeze({
  id: 'q-two-sum',
  title: 'Two Sum (indices)',
  statement:
    'Given an array of integers `nums` and an integer `target`, find the indices `i` and `j` (i < j) of the two numbers that add up to `target`. ' +
    'Exactly one valid pair exists, and the same element may not be used twice. Aim for better than O(n²) time.',
  inputFormat: [
    'Line 1: an integer `n`, the number of elements.',
    'Line 2: `n` space-separated integers, the elements of `nums`.',
    'Line 3: an integer `target`.',
  ],
  outputFormat: 'Print `i` and `j` separated by a single space.',
  constraints: ['2 ≤ n ≤ 10^5', '-10^9 ≤ nums[k] ≤ 10^9', '-10^9 ≤ target ≤ 10^9', 'Exactly one valid answer exists.'],
  // Test cases belong to the problem, not the candidate. "sample" cases are
  // shown in the statement; "hidden" cases are never sent to the candidate and
  // are shown only to reviewers, to check the submitted code against. The app
  // does not run code, so reviewers check them by reading the solution.
  testCases: [
    { id: 'sample-1', visibility: 'sample', input: '4\n2 7 11 15\n9', output: '0 1', checks: 'nums[0] + nums[1] = 2 + 7 = 9' },
    { id: 'sample-2', visibility: 'sample', input: '3\n3 2 4\n6', output: '1 2', checks: 'nums[1] + nums[2] = 2 + 4 = 6 (3 + 3 would reuse index 0)' },
    { id: 'hidden-duplicates', visibility: 'hidden', input: '2\n3 3\n6', output: '0 1', checks: 'Equal values: two different indices with the same number' },
    { id: 'hidden-negatives', visibility: 'hidden', input: '4\n-1 -2 -3 -5\n-8', output: '2 3', checks: 'All numbers negative' },
    { id: 'hidden-zeros', visibility: 'hidden', input: '4\n0 4 3 0\n0', output: '0 3', checks: 'Target 0 with two zeros far apart' },
    { id: 'hidden-extremes', visibility: 'hidden', input: '5\n1000000000 1 2 3 -1000000000\n0', output: '0 4', checks: 'Values at the ±10^9 limits; pair spans the whole array' },
    { id: 'hidden-last-pair', visibility: 'hidden', input: '5\n2 5 5 11 30\n41', output: '3 4', checks: 'Answer is the last two elements' },
  ],
});

/** Test cases the candidate may see (shown as samples in the statement). */
export const sampleTestCases = (question = QUESTION) => question.testCases.filter((t) => t.visibility === 'sample');
