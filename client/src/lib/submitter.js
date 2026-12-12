import { newId } from './ids.js';

export const SUBMIT_STATE = Object.freeze({
  IDLE: 'idle',
  SENDING: 'sending',
  RETRYING: 'retrying', // network down: payload is cached locally, retry scheduled
  DONE: 'done',
  FAILED: 'failed', // server rejected for a reason a retry cannot fix
});

export const backoffMs = (attempt) => Math.min(30_000, 1000 * 2 ** Math.max(0, attempt - 1));

/**
 * Owns the submission lifecycle (UC-04, UC-05):
 * 1. The payload and a stable submissionId are cached locally *before* the request.
 * 2. Network/5xx failures retry with exponential backoff using the same id.
 * 3. 2xx, or 409 already_submitted, both mean "done": the server has the answer.
 * 4. Concurrent calls (double click, timer + click) share the same attempt.
 */
export function createSubmitter({ submitFn, store, storageKey, onChange = () => {}, schedule = setTimeout, cancel = clearTimeout }) {
  let state = SUBMIT_STATE.IDLE;
  let attempt = 0;
  let timer = null;
  let runRetry = null;
  let current = null;
  let lastError = null;

  const set = (next, extra = {}) => {
    state = next;
    onChange({ state, attempt, nextRetryMs: extra.nextRetryMs ?? null, error: lastError, result: extra.result ?? null });
  };

  async function attemptOnce(payload) {
    attempt += 1;
    set(SUBMIT_STATE.SENDING);
    try {
      const { data } = await submitFn(payload);
      return finish(data);
    } catch (err) {
      lastError = err;
      if (err.status === 409 && err.code === 'already_submitted') return finish(err.details ?? null);
      if (err.status === 0 || err.status >= 500) {
        const wait = backoffMs(attempt);
        set(SUBMIT_STATE.RETRYING, { nextRetryMs: wait });
        return new Promise((resolve) => {
          runRetry = () => {
            timer = null;
            runRetry = null;
            resolve(attemptOnce(payload));
          };
          timer = schedule(() => runRetry?.(), wait);
        });
      }
      store.remove(storageKey);
      set(SUBMIT_STATE.FAILED);
      return { ok: false, error: err };
    }
  }

  function finish(result) {
    store.remove(storageKey);
    current = null;
    set(SUBMIT_STATE.DONE, { result });
    return { ok: true, result };
  }

  return {
    /**
     * Starts (or joins) a submission with { code, language, reason, events }
     * (events = telemetry not yet sent, stored by the server with the submission). Re-uses a
     * cached payload if one exists, so a retry after a refresh sends exactly
     * the code and language that were captured at submit time.
     */
    submit({ code, language, reason, events = [] }) {
      if (current) return current;
      if (state === SUBMIT_STATE.DONE) return Promise.resolve({ ok: true, result: null });
      const cached = store.get(storageKey);
      const payload = cached ?? { code, language, reason, events, submissionId: newId('sub') };
      store.set(storageKey, payload);
      current = attemptOnce(payload);
      return current;
    },
    /** Skip the backoff wait (e.g. when the browser reports it is back online). */
    retryNow() {
      if (state !== SUBMIT_STATE.RETRYING || !runRetry) return;
      cancel(timer);
      runRetry(); // resolves the original submit() promise with the new attempt
    },
    hasPending: () => store.get(storageKey) != null,
    get state() {
      return state;
    },
    dispose() {
      if (timer) cancel(timer);
    },
  };
}
