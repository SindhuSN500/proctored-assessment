import { describe, expect, it } from 'vitest';
import { SESSION_STATUS, SUBMISSION_TIMING } from '../../shared/constants.js';
import {
  classifySubmission,
  clientRemainingMs,
  computeExpiresAt,
  effectiveStatus,
  formatClock,
  isOpen,
  remainingMs,
} from '../../shared/timing.js';

const T0 = 1_700_000_000_000;
const MIN = 60_000;
const GRACE = 30_000;

describe('computeExpiresAt', () => {
  it('adds the duration to the server start time', () => {
    expect(computeExpiresAt(T0, 15 * MIN)).toBe(T0 + 15 * MIN);
  });
  it.each([[NaN, 1], [T0, 0], [T0, -5], [undefined, 1000]])('rejects invalid input (%s, %s)', (start, dur) => {
    expect(() => computeExpiresAt(start, dur)).toThrow(TypeError);
  });
});

describe('remainingMs / clientRemainingMs', () => {
  it('never goes negative', () => {
    expect(remainingMs(T0, T0 + 5000)).toBe(0);
  });
  it('uses the server offset so a skewed client clock gains no time', () => {
    const expiresAt = T0 + 15 * MIN;
    // Client clock is 10 minutes behind the server; offset corrects it.
    const clientNow = T0 - 10 * MIN;
    expect(clientRemainingMs({ expiresAt, offsetMs: 10 * MIN }, clientNow)).toBe(15 * MIN);
    expect(clientRemainingMs({ expiresAt, offsetMs: 0 }, clientNow)).toBe(25 * MIN); // what an uncorrected clock would show
  });
});

describe('classifySubmission', () => {
  const expiresAt = T0 + 15 * MIN;
  it.each([
    [expiresAt - 1, SUBMISSION_TIMING.ON_TIME],
    [expiresAt, SUBMISSION_TIMING.ON_TIME],
    [expiresAt + 1, SUBMISSION_TIMING.WITHIN_GRACE],
    [expiresAt + GRACE, SUBMISSION_TIMING.WITHIN_GRACE],
    [expiresAt + GRACE + 1, SUBMISSION_TIMING.LATE],
  ])('submittedAt=%s → %s', (submittedAt, expected) => {
    expect(classifySubmission({ expiresAt, graceMs: GRACE, submittedAt })).toBe(expected);
  });
});

describe('effectiveStatus / isOpen', () => {
  const s = { expiresAt: T0 + 15 * MIN, submittedAt: null };
  it('is in progress until the grace window closes', () => {
    expect(effectiveStatus(s, s.expiresAt + GRACE, GRACE)).toBe(SESSION_STATUS.IN_PROGRESS);
    expect(isOpen(s, s.expiresAt + GRACE, GRACE)).toBe(true);
  });
  it('becomes expired after the grace window with no submission', () => {
    expect(effectiveStatus(s, s.expiresAt + GRACE + 1, GRACE)).toBe(SESSION_STATUS.EXPIRED);
    expect(isOpen(s, s.expiresAt + GRACE + 1, GRACE)).toBe(false);
  });
  it('submitted wins over expired and closes the session', () => {
    const done = { ...s, submittedAt: T0 + MIN };
    expect(effectiveStatus(done, T0 + 99 * MIN, GRACE)).toBe(SESSION_STATUS.SUBMITTED);
    expect(isOpen(done, T0 + 2 * MIN, GRACE)).toBe(false);
  });
});

describe('formatClock', () => {
  it.each([[15 * MIN, '15:00'], [61_000, '01:01'], [999, '00:01'], [0, '00:00'], [-500, '00:00']])('%s → %s', (ms, out) => {
    expect(formatClock(ms)).toBe(out);
  });
});
