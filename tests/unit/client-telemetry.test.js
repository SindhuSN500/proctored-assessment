import { describe, expect, it, vi } from 'vitest';
import { EVENT_TYPES } from '../../shared/constants.js';
import { attachFocusListeners, createFocusTracker } from '../../client/src/lib/focusTracker.js';
import { pasteEventFrom } from '../../client/src/lib/paste.js';
import { TelemetryQueue } from '../../client/src/lib/telemetryQueue.js';
import { validateOnboarding } from '../../client/src/lib/validation.js';

const memoryStore = () => {
  const m = new Map();
  return { get: (k, d = null) => (m.has(k) ? structuredClone(m.get(k)) : d), set: (k, v) => m.set(k, structuredClone(v)), remove: (k) => m.delete(k), m };
};

describe('validateOnboarding (UC-01)', () => {
  const ok = { name: 'Ana', email: 'ana@example.com', webcam: true, screen: true };
  it('passes a complete form', () => expect(validateOnboarding(ok)).toEqual({}));
  it.each([
    ['empty name', { ...ok, name: '' }, 'name'],
    ['whitespace name', { ...ok, name: '   ' }, 'name'],
    ['empty email', { ...ok, email: '' }, 'email'],
    ['bad email', { ...ok, email: 'ana@' }, 'email'],
    ['no webcam consent', { ...ok, webcam: false }, 'consent'],
    ['no screen consent', { ...ok, screen: false }, 'consent'],
  ])('blocks %s', (_n, form, field) => expect(validateOnboarding(form)).toHaveProperty(field));
});

describe('focus tracker (UC-02)', () => {
  it('emits strictly alternating blur/focus with increasing timestamps under rapid switching', () => {
    const out = [];
    const t = createFocusTracker({ emit: (e) => out.push(e), now: () => 1000 }); // frozen clock = worst case
    for (let i = 0; i < 50; i++) {
      t.lost('window');
      t.lost('visibility'); // duplicate signal from the same switch
      t.regained('visibility');
      t.regained('window');
    }
    expect(out).toHaveLength(100);
    out.forEach((e, i) => expect(e.type).toBe(i % 2 === 0 ? EVENT_TYPES.BLUR : EVENT_TYPES.FOCUS));
    for (let i = 1; i < out.length; i++) expect(out[i].ts).toBeGreaterThan(out[i - 1].ts);
  });

  it('ignores a focus when already focused', () => {
    const emit = vi.fn();
    const t = createFocusTracker({ emit });
    expect(t.regained()).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  it('wires and unwires DOM listeners', () => {
    const emit = vi.fn();
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const detach = attachFocusListeners(createFocusTracker({ emit }), win, doc);
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    win.dispatchEvent(new Event('blur')); // same switch, must not double count
    win.dispatchEvent(new Event('focus'));
    expect(emit.mock.calls.map(([e]) => e.type)).toEqual([EVENT_TYPES.BLUR, EVENT_TYPES.FOCUS]);
    detach();
    win.dispatchEvent(new Event('blur'));
    expect(emit).toHaveBeenCalledTimes(2);
  });
});

describe('pasteEventFrom (UC-03)', () => {
  const evt = (getData) => ({ clipboardData: { getData } });
  it('records only the length', () => {
    expect(pasteEventFrom(evt(() => 'hello'), 5)).toEqual({ type: EVENT_TYPES.PASTE, ts: 5, data: { length: 5, readable: true } });
  });
  it('handles a zero-length paste', () => {
    expect(pasteEventFrom(evt(() => ''), 5).data).toEqual({ length: 0, readable: true });
  });
  it('does not throw when clipboard access is denied', () => {
    const r = pasteEventFrom(evt(() => { throw new DOMException('denied', 'NotAllowedError'); }), 5);
    expect(r.data).toEqual({ length: 0, readable: false });
  });
  it.each([[undefined], [{}], [{ clipboardData: null }]])('survives a malformed event %#', (e) => {
    expect(() => pasteEventFrom(e)).not.toThrow();
    expect(pasteEventFrom(e).data.readable).toBe(false);
  });
});

describe('TelemetryQueue', () => {
  const ok = () => Promise.resolve({ ok: true, status: 202 });

  it('formats events with an id, type, ts and data', () => {
    const q = new TelemetryQueue({ send: ok, store: memoryStore(), storageKey: 'q' });
    const e = q.enqueue({ type: EVENT_TYPES.BLUR, ts: 42 });
    expect(e).toMatchObject({ type: EVENT_TYPES.BLUR, ts: 42, data: {} });
    expect(e.id).toMatch(/^evt-[A-Za-z0-9-]{8,}$/);
  });

  it('keeps a single flush in flight and keeps events captured during it', async () => {
    let release;
    const send = vi.fn(() => new Promise((r) => { release = () => r({ ok: true, status: 202 }); }));
    const q = new TelemetryQueue({ send, store: memoryStore(), storageKey: 'q' });
    q.enqueue({ type: EVENT_TYPES.BLUR });
    const p1 = q.flush();
    const p2 = q.flush();
    expect(p1).toBe(p2);
    q.enqueue({ type: EVENT_TYPES.FOCUS }); // arrives mid-flight
    release();
    await p1;
    expect(send).toHaveBeenCalledTimes(1);
    expect(q.size).toBe(1);
    expect(q.pending[0].type).toBe(EVENT_TYPES.FOCUS);
  });

  it('keeps events on network failure and resends them with the same ids', async () => {
    const send = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockImplementation(ok);
    const q = new TelemetryQueue({ send, store: memoryStore(), storageKey: 'q' });
    const e = q.enqueue({ type: EVENT_TYPES.PASTE, data: { length: 3 } });
    expect((await q.flush()).error).toBeDefined();
    expect(q.size).toBe(1);
    await q.flush();
    expect(send.mock.calls[1][0][0].id).toBe(e.id);
    expect(q.size).toBe(0);
  });

  it('keeps events on 5xx', async () => {
    const q = new TelemetryQueue({ send: () => Promise.resolve({ ok: false, status: 503 }), store: memoryStore(), storageKey: 'q' });
    q.enqueue({ type: EVENT_TYPES.BLUR });
    await q.flush();
    expect(q.size).toBe(1);
    expect(q.consecutiveFailures).toBe(1);
  });

  it('closes on 409 (session finalized) and ignores further events', async () => {
    const q = new TelemetryQueue({ send: () => Promise.resolve({ ok: false, status: 409 }), store: memoryStore(), storageKey: 'q' });
    q.enqueue({ type: EVENT_TYPES.BLUR });
    expect((await q.flush()).closed).toBe(true);
    expect(q.enqueue({ type: EVENT_TYPES.FOCUS })).toBeNull();
    expect(q.size).toBe(0);
  });

  it('persists the queue and restores it (page refresh)', () => {
    const store = memoryStore();
    new TelemetryQueue({ send: ok, store, storageKey: 'q' }).enqueue({ type: EVENT_TYPES.BLUR, ts: 1 });
    const restored = new TelemetryQueue({ send: ok, store, storageKey: 'q' });
    expect(restored.size).toBe(1);
  });

  it('recovers from a corrupted persisted queue', () => {
    const store = memoryStore();
    store.set('q', 'garbage');
    expect(new TelemetryQueue({ send: ok, store, storageKey: 'q' }).size).toBe(0);
  });

  it('drains in batches', async () => {
    const send = vi.fn(ok);
    const q = new TelemetryQueue({ send, store: memoryStore(), storageKey: 'q', maxBatch: 2 });
    for (let i = 0; i < 5; i++) q.enqueue({ type: EVENT_TYPES.BLUR });
    await q.drain();
    expect(send).toHaveBeenCalledTimes(3);
    expect(q.size).toBe(0);
  });
});

describe('TelemetryQueue.pendingForUnload (BUG-14)', () => {
  const never = () => new Promise(() => {});

  it('sends switches and pastes but leaves snapshots for the next load', () => {
    const q = new TelemetryQueue({ send: never, store: memoryStore(), storageKey: 'q' });
    q.enqueue({ type: EVENT_TYPES.BLUR, ts: 1, data: { reason: 'navigation' } });
    q.enqueue({ type: EVENT_TYPES.SNAPSHOT, ts: 2, data: { image: 'data:image/jpeg;base64,' + 'A'.repeat(20_000) } });
    q.enqueue({ type: EVENT_TYPES.PASTE, ts: 3, data: { length: 150 } });
    expect(q.pendingForUnload().map((e) => e.type)).toEqual([EVENT_TYPES.BLUR, EVENT_TYPES.PASTE]);
    expect(q.pending).toHaveLength(3); // nothing is dropped from the persisted queue
  });

  it('stays under the keepalive size limit', () => {
    const q = new TelemetryQueue({ send: never, store: memoryStore(), storageKey: 'q' });
    for (let i = 0; i < 300; i++) q.enqueue({ type: EVENT_TYPES.PASTE, ts: i + 1, data: { length: 5 } }); // ~24 KB queued
    expect(JSON.stringify(q.pendingForUnload(4_000)).length).toBeLessThanOrEqual(4_000);
  });
});

describe('TelemetryQueue batch size', () => {
  it('splits a backlog of large snapshots so each request stays under the byte limit', async () => {
    const sent = [];
    const q = new TelemetryQueue({ send: (b) => { sent.push(b); return Promise.resolve({ ok: true, status: 202 }); }, store: memoryStore(), storageKey: 'q', maxBatchBytes: 100_000 });
    for (let i = 0; i < 6; i++) q.enqueue({ type: EVENT_TYPES.SNAPSHOT, ts: i + 1, data: { image: 'data:image/jpeg;base64,' + 'A'.repeat(40_000) } });
    await q.drain();
    expect(sent.map((b) => b.length)).toEqual([2, 2, 2]);
    expect(q.pending).toHaveLength(0);
  });
});
