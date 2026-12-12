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

// Reviewer heuristics (spec section 2, "Summary flags").
export const FLAG_THRESHOLDS = Object.freeze({
  MAX_TAB_SWITCHES: 3, // more than this is flagged
  LARGE_PASTE_CHARS: 100, // more than this is flagged
  CLOCK_SKEW_MS: 2 * 60 * 1000, // client vs server timestamp disagreement
  LONG_ABSENCE_MS: 60 * 1000, // total time away from the tab
});

export const LIMITS = Object.freeze({
  NAME_MAX: 100,
  EMAIL_MAX: 254,
  CODE_MAX_CHARS: 100_000,
  EVENTS_PER_BATCH: 200,
  SNAPSHOT_MAX_CHARS: 80_000, // ~60 KB JPEG as a data URL
});

export const QUESTION = Object.freeze({
  id: 'q-two-sum',
  title: 'Two Sum (indices)',
  language: 'javascript',
  prompt:
    'Write a function `twoSum(nums, target)` that returns the indices `[i, j]` (i < j) of the two numbers in `nums` that add up to `target`. ' +
    'Assume exactly one solution exists and you may not use the same element twice. Aim for better than O(n²) time.\n\n' +
    'Example: twoSum([2, 7, 11, 15], 9) → [0, 1]',
  starterCode: 'function twoSum(nums, target) {\n  // your code here\n}\n',
});
