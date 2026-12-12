import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backoffMs, createSubmitter, SUBMIT_STATE } from '../../client/src/lib/submitter.js';

const memoryStore = () => {
  const m = new Map();
  return { get: (k, d = null) => (m.has(k) ? m.get(k) : d), set: (k, v) => m.set(k, v), remove: (k) => m.delete(k), m };
};
const apiError = (status, code, details) => Object.assign(new Error(code), { status, code, details });

describe('submitter (UC-04 / UC-05)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('backoff grows exponentially and is capped', () => {
    expect([1, 2, 3, 4, 10].map(backoffMs)).toEqual([1000, 2000, 4000, 8000, 30000]);
  });

  it('caches the payload before sending and clears it on success', async () => {
    const store = memoryStore();
    let seenDuringSend;
    const submitFn = vi.fn(async () => {
      seenDuringSend = store.get('k');
      return { data: { status: 'submitted' } };
    });
    const s = createSubmitter({ submitFn, store, storageKey: 'k' });
    const r = await s.submit({ code: 'x', reason: 'manual' });
    expect(seenDuringSend).toMatchObject({ code: 'x', reason: 'manual' });
    expect(seenDuringSend.submissionId).toMatch(/^sub-/);
    expect(r.ok).toBe(true);
    expect(store.get('k')).toBeNull();
    expect(s.state).toBe(SUBMIT_STATE.DONE);
  });

  it('includes the selected language in the cached payload and the request', async () => {
    const store = memoryStore();
    const submitFn = vi.fn(async () => ({ data: {} }));
    const s = createSubmitter({ submitFn, store, storageKey: 'k' });
    await s.submit({ code: 'print(1)', language: 'python', reason: 'auto' });
    expect(submitFn.mock.calls[0][0]).toMatchObject({ code: 'print(1)', language: 'python', reason: 'auto' });
  });

  it('a retried auto-submit after a refresh resends the original language, not the current one', async () => {
    const store = memoryStore();
    store.set('k', { code: 'int main(){}', language: 'c', reason: 'auto', submissionId: 'sub-cached-c' });
    const submitFn = vi.fn(async () => ({ data: {} }));
    await createSubmitter({ submitFn, store, storageKey: 'k' }).submit({ code: 'other', language: 'java', reason: 'manual' });
    expect(submitFn).toHaveBeenCalledWith({ code: 'int main(){}', language: 'c', reason: 'auto', submissionId: 'sub-cached-c' });
  });

  it('shares one request between concurrent calls (double click / timer + click)', async () => {
    const submitFn = vi.fn(async () => ({ data: {} }));
    const s = createSubmitter({ submitFn, store: memoryStore(), storageKey: 'k' });
    await Promise.all([s.submit({ code: 'a' }), s.submit({ code: 'b' }), s.submit({ code: 'c' })]);
    expect(submitFn).toHaveBeenCalledTimes(1);
    await s.submit({ code: 'd' }); // after done: no-op
    expect(submitFn).toHaveBeenCalledTimes(1);
  });

  it('retries a dropped network with the same submissionId, then succeeds', async () => {
    const submitFn = vi.fn().mockRejectedValueOnce(apiError(0, 'network_error')).mockRejectedValueOnce(apiError(503, 'x')).mockResolvedValue({ data: { ok: 1 } });
    const states = [];
    const store = memoryStore();
    const s = createSubmitter({ submitFn, store, storageKey: 'k', onChange: (st) => states.push(st.state) });
    const p = s.submit({ code: 'x', reason: 'auto' });
    await vi.advanceTimersByTimeAsync(0);
    expect(s.state).toBe(SUBMIT_STATE.RETRYING);
    expect(store.get('k')).not.toBeNull(); // local fallback cache present while offline
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(2000);
    expect((await p).ok).toBe(true);
    const ids = submitFn.mock.calls.map(([payload]) => payload.submissionId);
    expect(new Set(ids).size).toBe(1);
    expect(states).toContain(SUBMIT_STATE.RETRYING);
  });

  it('retryNow skips the wait and resolves the original promise', async () => {
    const submitFn = vi.fn().mockRejectedValueOnce(apiError(0, 'network_error')).mockResolvedValue({ data: {} });
    const s = createSubmitter({ submitFn, store: memoryStore(), storageKey: 'k' });
    const p = s.submit({ code: 'x' });
    await vi.advanceTimersByTimeAsync(0);
    s.retryNow();
    expect((await p).ok).toBe(true);
    expect(submitFn).toHaveBeenCalledTimes(2);
  });

  it('treats 409 already_submitted as done', async () => {
    const submitFn = vi.fn().mockRejectedValue(apiError(409, 'already_submitted', { status: 'submitted' }));
    const s = createSubmitter({ submitFn, store: memoryStore(), storageKey: 'k' });
    expect(await s.submit({ code: 'x' })).toEqual({ ok: true, result: { status: 'submitted' } });
  });

  it('does not retry a 400 and clears the cache', async () => {
    const store = memoryStore();
    const submitFn = vi.fn().mockRejectedValue(apiError(400, 'validation_error'));
    const s = createSubmitter({ submitFn, store, storageKey: 'k' });
    expect((await s.submit({ code: 'x' })).ok).toBe(false);
    expect(s.state).toBe(SUBMIT_STATE.FAILED);
    expect(store.get('k')).toBeNull();
  });

  it('resumes a cached payload after a refresh', async () => {
    const store = memoryStore();
    store.set('k', { code: 'saved', reason: 'auto', submissionId: 'sub-cached-1' });
    const submitFn = vi.fn(async () => ({ data: {} }));
    const s = createSubmitter({ submitFn, store, storageKey: 'k' });
    expect(s.hasPending()).toBe(true);
    await s.submit({});
    expect(submitFn).toHaveBeenCalledWith({ code: 'saved', reason: 'auto', submissionId: 'sub-cached-1' });
  });

  it('includes unsent telemetry in the payload and keeps it for retries (BUG-15)', async () => {
    const store = memoryStore();
    const submitFn = vi.fn(async () => ({ data: { ok: true } }));
    const s = createSubmitter({ submitFn, store, storageKey: 'k' });
    const events = [{ id: 'evt-aaaaaaaa', type: 'integrity_blur', ts: 1, data: { reason: 'window' } }];
    await s.submit({ code: 'x', language: 'java', reason: 'manual', events });
    expect(submitFn.mock.calls[0][0]).toMatchObject({ code: 'x', language: 'java', events });
  });
});
