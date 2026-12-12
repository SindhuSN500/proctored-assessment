import { describe, expect, it } from 'vitest';
import { EVENT_TYPES, LIMITS } from '../../shared/constants.js';
import { normalizeStoredEvent, validateEvent } from '../../server/domain/events.js';

const base = { id: 'evt-12345678', ts: 1_700_000_000_000 };
const tinyJpeg = 'data:image/jpeg;base64,/9j/4AAQ';

describe('validateEvent', () => {
  it('accepts a well-formed blur and normalizes the reason', () => {
    const r = validateEvent({ ...base, type: EVENT_TYPES.BLUR, data: { reason: 'visibility' } });
    expect(r).toEqual({ ok: true, event: { ...base, type: EVENT_TYPES.BLUR, data: { reason: 'visibility' } } });
  });

  it('defaults missing data and unknown reasons', () => {
    const r = validateEvent({ ...base, type: EVENT_TYPES.FOCUS });
    expect(r.ok).toBe(true);
    expect(r.event.data).toEqual({ reason: 'window' });
  });

  it('accepts a zero-length paste (UC-03 edge)', () => {
    const r = validateEvent({ ...base, type: EVENT_TYPES.PASTE, data: { length: 0 } });
    expect(r.ok).toBe(true);
    expect(r.event.data).toEqual({ length: 0, readable: true });
  });

  it('keeps readable:false for an unreadable clipboard', () => {
    const r = validateEvent({ ...base, type: EVENT_TYPES.PASTE, data: { length: 0, readable: false } });
    expect(r.event.data.readable).toBe(false);
  });

  it('strips fields that are not on the whitelist (tampering)', () => {
    const r = validateEvent({ ...base, type: EVENT_TYPES.PASTE, data: { length: 5, content: 'secret', isAdmin: true }, extra: 1 });
    expect(r.event).toEqual({ ...base, type: EVENT_TYPES.PASTE, data: { length: 5, readable: true } });
  });

  it.each([
    ['non-object', 'nope', /object/],
    ['missing id', { type: EVENT_TYPES.BLUR, ts: 1 }, /id/],
    ['short id', { id: 'x', type: EVENT_TYPES.BLUR, ts: 1 }, /id/],
    ['id with symbols', { id: 'evt<script>1', type: EVENT_TYPES.BLUR, ts: 1 }, /id/],
    ['unknown type', { ...base, type: 'keylogger' }, /unknown event type/],
    ['string ts', { ...base, type: EVENT_TYPES.BLUR, ts: '123' }, /ts/],
    ['negative ts', { ...base, type: EVENT_TYPES.BLUR, ts: -1 }, /ts/],
    ['array data', { ...base, type: EVENT_TYPES.BLUR, data: [] }, /data/],
    ['negative paste', { ...base, type: EVENT_TYPES.PASTE, data: { length: -3 } }, /length/],
    ['fractional paste', { ...base, type: EVENT_TYPES.PASTE, data: { length: 1.5 } }, /length/],
    ['non-image snapshot', { ...base, type: EVENT_TYPES.SNAPSHOT, data: { image: 'javascript:alert(1)' } }, /data URL/],
  ])('rejects %s', (_name, raw, msg) => {
    const r = validateEvent(raw);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(msg);
  });

  it('rejects an oversized snapshot', () => {
    const image = `data:image/jpeg;base64,${'A'.repeat(LIMITS.SNAPSHOT_MAX_CHARS)}`;
    expect(validateEvent({ ...base, type: EVENT_TYPES.SNAPSHOT, data: { image } }).error).toMatch(/too large/);
  });

  it('accepts a language switch between two supported languages', () => {
    const r = validateEvent({ ...base, type: EVENT_TYPES.LANGUAGE, data: { from: 'java', to: 'python', extra: 1 } });
    expect(r).toEqual({ ok: true, event: { ...base, type: EVENT_TYPES.LANGUAGE, data: { from: 'java', to: 'python' } } });
  });

  it.each([
    ['unsupported target', { from: 'java', to: 'ruby' }],
    ['missing source', { to: 'python' }],
    ['no-op switch', { from: 'c', to: 'c' }],
    ['label instead of id', { from: 'Java', to: 'C#' }],
  ])('rejects a language switch with %s', (_n, data) => {
    expect(validateEvent({ ...base, type: EVENT_TYPES.LANGUAGE, data }).ok).toBe(false);
  });

  it.each([
    [{ status: 'present', count: 1 }, { status: 'present', count: 1 }],
    [{ status: 'missing', count: 0 }, { status: 'missing', count: 0 }],
    [{ status: 'multiple', count: 3 }, { status: 'multiple', count: 3 }],
    [{ status: 'unavailable', reason: 'no_camera', count: 9 }, { status: 'unavailable', count: 0, reason: 'no_camera' }],
  ])('accepts face status %j', (data, expected) => {
    expect(validateEvent({ ...base, type: EVENT_TYPES.FACE, data }).event.data).toEqual(expected);
  });

  it.each([
    ['unknown status', { status: 'blurry', count: 1 }],
    ['count that contradicts the status', { status: 'present', count: 2 }],
    ['multiple with one face', { status: 'multiple', count: 1 }],
    ['fractional count', { status: 'multiple', count: 2.5 }],
    ['absurd count', { status: 'multiple', count: 500 }],
  ])('rejects a face status with %s', (_n, data) => {
    expect(validateEvent({ ...base, type: EVENT_TYPES.FACE, data }).ok).toBe(false);
  });

  it('accepts phone status and clamps the confidence', () => {
    expect(validateEvent({ ...base, type: EVENT_TYPES.PHONE, data: { status: 'visible', score: 1.7 } }).event.data).toEqual({ status: 'visible', score: 1 });
    expect(validateEvent({ ...base, type: EVENT_TYPES.PHONE, data: { status: 'gone' } }).event.data).toEqual({ status: 'gone', score: null });
    expect(validateEvent({ ...base, type: EVENT_TYPES.PHONE, data: { status: 'maybe' } }).ok).toBe(false);
  });

  it('accepts a snapshot and coerces unknown sources to synthetic', () => {
    const r = validateEvent({ ...base, type: EVENT_TYPES.SNAPSHOT, data: { image: tinyJpeg, source: 'hacked' } });
    expect(r.event.data).toEqual({ image: tinyJpeg, source: 'synthetic' });
  });
});

describe('normalizeStoredEvent', () => {
  const row = { id: 1, client_event_id: 'evt-1', type: EVENT_TYPES.PASTE, client_ts: 10, server_ts: 20, data: '{"length":3}' };

  it('maps a good row', () => {
    expect(normalizeStoredEvent(row)).toEqual({ id: 'evt-1', type: EVENT_TYPES.PASTE, clientTs: 10, serverTs: 20, data: { length: 3 }, corrupt: false });
  });

  it.each([
    ['unparseable JSON', { ...row, data: '{not json' }, 'unreadable payload'],
    ['JSON that is not an object', { ...row, data: '42' }, 'payload is not an object'],
    ['unknown type', { ...row, type: 'mystery' }, 'unknown type'],
    ['no timestamps', { ...row, client_ts: null, server_ts: null }, 'missing timestamp'],
  ])('marks %s as corrupt instead of throwing', (_n, bad, reason) => {
    const e = normalizeStoredEvent(bad);
    expect(e.corrupt).toBe(true);
    expect(e.corruptReason).toBe(reason);
  });

  it('survives null and empty rows', () => {
    expect(() => normalizeStoredEvent(null)).not.toThrow();
    expect(normalizeStoredEvent({}).type).toBe('unknown');
  });
});

describe('integrity telemetry fixes (BUG-14, BUG-15)', () => {
  it('keeps the "navigation" reason for leaving the page itself', () => {
    for (const type of [EVENT_TYPES.BLUR, EVENT_TYPES.FOCUS]) {
      const r = validateEvent({ ...base, type, data: { reason: 'navigation' } });
      expect(r.ok).toBe(true);
      expect(r.event.data.reason).toBe('navigation');
    }
  });

  it('still maps an unknown reason to "window"', () => {
    expect(validateEvent({ ...base, type: EVENT_TYPES.BLUR, data: { reason: 'teleport' } }).event.data.reason).toBe('window');
  });

  it('accepts a snapshot stamped with its own session and keeps the stamp', () => {
    const r = validateEvent(
      { ...base, type: EVENT_TYPES.SNAPSHOT, data: { image: tinyJpeg, source: 'synthetic', session: 'abcd1234' } },
      { sessionId: 'abcd1234-ffff-4000-8000-000000000000' },
    );
    expect(r.ok).toBe(true);
    expect(r.event.data).toMatchObject({ source: 'synthetic', session: 'abcd1234' });
  });

  it('rejects a snapshot stamped with another session', () => {
    const r = validateEvent(
      { ...base, type: EVENT_TYPES.SNAPSHOT, data: { image: tinyJpeg, source: 'synthetic', session: 'zzzz9999' } },
      { sessionId: 'abcd1234-ffff-4000-8000-000000000000' },
    );
    expect(r.ok).toBe(false);
  });

  it('accepts an unstamped snapshot from older clients', () => {
    const r = validateEvent({ ...base, type: EVENT_TYPES.SNAPSHOT, data: { image: tinyJpeg, source: 'webcam' } }, { sessionId: 'abcd1234' });
    expect(r.ok).toBe(true);
  });
});

describe('evidence snapshot details', () => {
  const snap = (data) => validateEvent({ ...base, type: EVENT_TYPES.SNAPSHOT, data: { image: tinyJpeg, source: 'webcam', ...data } });

  it('keeps a known trigger and the face count', () => {
    expect(snap({ trigger: 'multiple_faces', faces: 3 }).event.data).toMatchObject({ trigger: 'multiple_faces', faces: 3 });
  });

  it('drops an unknown trigger and an impossible face count', () => {
    const d = snap({ trigger: 'made_up', faces: -1 }).event.data;
    expect(d).not.toHaveProperty('trigger');
    expect(d).not.toHaveProperty('faces');
    expect(snap({ faces: 2.5 }).event.data).not.toHaveProperty('faces');
  });
});
