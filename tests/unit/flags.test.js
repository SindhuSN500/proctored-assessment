import { describe, expect, it } from 'vitest';
import { EVENT_TYPES, SUBMISSION_TIMING } from '../../shared/constants.js';
import { aggregateFlags, buildAwayIntervals } from '../../server/domain/flags.js';

const T0 = 1_700_000_000_000;
const S = 1000;
const session = (over = {}) => ({ startedAt: T0, expiresAt: T0 + 900 * S, submittedAt: T0 + 60 * S, submissionTiming: SUBMISSION_TIMING.ON_TIME, ...over });
let n = 0;
const ev = (type, at, data = {}, over = {}) => ({ id: `e${n++}`, type, clientTs: T0 + at, serverTs: T0 + at + 50, data, corrupt: false, ...over });
const snaps = (count) => Array.from({ length: count }, (_, i) => ev(EVENT_TYPES.SNAPSHOT, (i + 1) * 30 * S, { source: 'synthetic' }));
const codes = (r) => r.flags.map((f) => f.code);

describe('buildAwayIntervals', () => {
  it('pairs blur/focus and ignores duplicate blurs', () => {
    const events = [ev(EVENT_TYPES.BLUR, 1000), ev(EVENT_TYPES.BLUR, 1500), ev(EVENT_TYPES.FOCUS, 3000), ev(EVENT_TYPES.FOCUS, 3500)];
    expect(buildAwayIntervals(events)).toEqual([{ start: T0 + 1000, end: T0 + 3000 }]);
  });
  it('leaves an unmatched trailing blur open', () => {
    expect(buildAwayIntervals([ev(EVENT_TYPES.BLUR, 5000)])).toEqual([{ start: T0 + 5000, end: null }]);
  });
  it('sorts out-of-order events before pairing', () => {
    const events = [ev(EVENT_TYPES.FOCUS, 3000), ev(EVENT_TYPES.BLUR, 1000)];
    expect(buildAwayIntervals(events)).toEqual([{ start: T0 + 1000, end: T0 + 3000 }]);
  });
});

describe('aggregateFlags', () => {
  it('a clean session has no flags and a perfect score', () => {
    const r = aggregateFlags({ session: session(), events: snaps(2), nowMs: T0 + 61 * S });
    expect(r.flags).toEqual([]);
    expect(r.integrityScore).toBe(100);
    expect(r.flaggedEventCount).toBe(0);
  });

  it('3 tab switches is fine, 4 is flagged (threshold is "> 3")', () => {
    const switches = (k) => Array.from({ length: k }, (_, i) => [ev(EVENT_TYPES.BLUR, i * 4000 + 1000), ev(EVENT_TYPES.FOCUS, i * 4000 + 2000)]).flat();
    expect(codes(aggregateFlags({ session: session(), events: [...snaps(2), ...switches(3)], nowMs: 0 }))).not.toContain('excessive_tab_switches');
    const r = aggregateFlags({ session: session(), events: [...snaps(2), ...switches(4)], nowMs: 0 });
    expect(codes(r)).toContain('excessive_tab_switches');
    expect(r.stats.tabSwitches).toBe(4);
  });

  it('100-char paste is fine, 101 is flagged (threshold is "> 100")', () => {
    expect(codes(aggregateFlags({ session: session(), events: [...snaps(2), ev(EVENT_TYPES.PASTE, 500, { length: 100 })], nowMs: 0 }))).toEqual([]);
    const r = aggregateFlags({ session: session(), events: [...snaps(2), ev(EVENT_TYPES.PASTE, 500, { length: 101 })], nowMs: 0 });
    expect(codes(r)).toEqual(['large_paste']);
    expect(r.flags[0].message).toContain('largest 101');
  });

  it('flags a long total absence, counting an unclosed blur up to session end', () => {
    const s = session({ submittedAt: T0 + 120 * S });
    const r = aggregateFlags({ session: s, events: [...snaps(4), ev(EVENT_TYPES.BLUR, 10 * S)], nowMs: 0 });
    expect(r.stats.awayMs).toBe(110 * S); // open blur runs until submittedAt (120s)
    expect(codes(r)).toContain('long_absence');
  });

  it('flags late submissions', () => {
    const r = aggregateFlags({ session: session({ submissionTiming: SUBMISSION_TIMING.LATE }), events: snaps(2), nowMs: 0 });
    expect(codes(r)).toContain('late_submission');
    expect(r.integrityScore).toBe(80);
  });

  it('flags missing snapshots with one interval of slack', () => {
    const s = session({ submittedAt: T0 + 300 * S }); // 10 expected
    expect(codes(aggregateFlags({ session: s, events: snaps(9), nowMs: 0 }))).not.toContain('missing_snapshots');
    expect(codes(aggregateFlags({ session: s, events: snaps(5), nowMs: 0 }))).toContain('missing_snapshots');
  });

  it('uses "now" as the end of an in-progress session', () => {
    const s = session({ submittedAt: null, submissionTiming: null });
    const r = aggregateFlags({ session: s, events: [], nowMs: T0 + 95 * S });
    expect(r.stats.expectedSnapshots).toBe(3);
  });

  it('flags client clocks far from the server clock', () => {
    const skewed = ev(EVENT_TYPES.FOCUS, 1000, {}, { serverTs: T0 + 1000 + 5 * 60 * S });
    expect(codes(aggregateFlags({ session: session(), events: [...snaps(2), skewed], nowMs: 0 }))).toContain('clock_skew');
  });

  it('counts corrupt events but excludes them from analysis', () => {
    const corrupt = { id: 'x', type: EVENT_TYPES.PASTE, clientTs: T0, serverTs: T0, data: { length: 9999 }, corrupt: true };
    const r = aggregateFlags({ session: session(), events: [...snaps(2), corrupt], nowMs: 0 });
    expect(codes(r)).toEqual(['corrupt_telemetry']);
    expect(r.stats.largePastes).toBe(0);
    expect(r.flaggedEventCount).toBe(1);
  });

  it('score never drops below zero', () => {
    const many = Array.from({ length: 40 }, (_, i) => ev(EVENT_TYPES.PASTE, i * 10, { length: 500 }));
    expect(aggregateFlags({ session: session(), events: many, nowMs: 0 }).integrityScore).toBe(0);
  });
});
