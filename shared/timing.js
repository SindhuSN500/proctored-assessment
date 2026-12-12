import { SESSION_STATUS, SUBMISSION_TIMING } from './constants.js';

/** Deadline is derived on the server from its own clock, never from the client. */
export function computeExpiresAt(startedAtMs, durationMs) {
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(durationMs) || durationMs <= 0) {
    throw new TypeError('startedAtMs and a positive durationMs are required');
  }
  return startedAtMs + durationMs;
}

export function remainingMs(expiresAtMs, nowMs) {
  return Math.max(0, expiresAtMs - nowMs);
}

/** Classify a submission against the authoritative deadline. */
export function classifySubmission({ expiresAt, graceMs, submittedAt }) {
  if (submittedAt <= expiresAt) return SUBMISSION_TIMING.ON_TIME;
  if (submittedAt <= expiresAt + graceMs) return SUBMISSION_TIMING.WITHIN_GRACE;
  return SUBMISSION_TIMING.LATE;
}

/** True while the server should still accept telemetry and submissions without a late flag. */
export function isOpen({ expiresAt, submittedAt }, nowMs, graceMs) {
  return submittedAt == null && nowMs <= expiresAt + graceMs;
}

/**
 * Status is derived, not stored, for the expired case: a session that nobody
 * submitted becomes "expired" the moment the grace window closes, with no
 * background job required.
 */
export function effectiveStatus({ submittedAt, expiresAt }, nowMs, graceMs) {
  if (submittedAt != null) return SESSION_STATUS.SUBMITTED;
  if (nowMs > expiresAt + graceMs) return SESSION_STATUS.EXPIRED;
  return SESSION_STATUS.IN_PROGRESS;
}

/**
 * Client-side countdown. `offsetMs` = serverNow - clientNow measured at sync,
 * so a candidate who changes their OS clock does not gain time.
 */
export function clientRemainingMs({ expiresAt, offsetMs = 0 }, clientNowMs) {
  return remainingMs(expiresAt, clientNowMs + offsetMs);
}

export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
