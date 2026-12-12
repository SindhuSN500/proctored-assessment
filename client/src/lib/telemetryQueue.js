import { newId } from './ids.js';

/**
 * Buffered, retrying telemetry sender.
 *
 * - Events get a client id on enqueue, so a batch retried after a lost response
 *   is de-duplicated by the server instead of double-counted.
 * - Only one flush is in flight at a time; events captured during a flush stay
 *   queued for the next one (no overlap, no loss under rapid switching).
 * - The queue is persisted so a refresh or crash does not drop events.
 * - A 409 means the session is closed: the queue stops accepting events.
 */
export class TelemetryQueue {
  constructor({ send, store, storageKey, maxBatch = 50, maxBatchBytes = 1_500_000 }) {
    this.send = send;
    this.store = store;
    this.storageKey = storageKey;
    this.maxBatch = maxBatch;
    this.maxBatchBytes = maxBatchBytes; // stays under the server's 2 MB request limit even with many snapshots
    this.pending = store?.get(storageKey, []) ?? [];
    if (!Array.isArray(this.pending)) this.pending = [];
    this.inFlight = null;
    this.closed = false;
    this.consecutiveFailures = 0;
  }

  enqueue(event) {
    if (this.closed) return null;
    const full = { id: event.id ?? newId('evt'), type: event.type, ts: event.ts ?? Date.now(), data: event.data ?? {} };
    this.pending.push(full);
    this.#persist();
    return full;
  }

  get size() {
    return this.pending.length;
  }

  /** The oldest events that fit in one request: at most maxBatch events and maxBatchBytes (always at least one). */
  nextBatch() {
    const batch = [];
    let bytes = 0;
    for (const e of this.pending) {
      const size = JSON.stringify(e).length;
      if (batch.length && (batch.length >= this.maxBatch || bytes + size > this.maxBatchBytes)) break;
      batch.push(e);
      bytes += size;
    }
    return batch;
  }

  /** Sends queued events. Safe to call as often as you like. */
  flush() {
    if (this.inFlight) return this.inFlight;
    if (this.closed || this.pending.length === 0) return Promise.resolve({ sent: 0 });

    const batch = this.nextBatch();
    this.inFlight = (async () => {
      try {
        const res = await this.send(batch);
        if (res.status === 409 || res.status === 401) {
          this.close();
          return { sent: 0, closed: true };
        }
        if (!res.ok && res.status !== 400) throw new Error(`HTTP ${res.status}`);
        // 2xx, or 400 for a batch the server will never accept: drop it either way.
        const sentIds = new Set(batch.map((e) => e.id));
        this.pending = this.pending.filter((e) => !sentIds.has(e.id));
        this.consecutiveFailures = 0;
        this.#persist();
        return { sent: batch.length };
      } catch (error) {
        this.consecutiveFailures += 1;
        return { sent: 0, error };
      } finally {
        this.inFlight = null;
      }
    })();
    return this.inFlight;
  }

  /** Flushes repeatedly until the queue is empty or a flush fails. */
  async drain() {
    while (this.pending.length && !this.closed) {
      const r = await this.flush();
      if (r.error || r.closed || r.sent === 0) return r;
    }
    return { sent: 0 };
  }

  /**
   * Events small enough to send while the page is unloading (browsers cap a
   * keepalive request at about 64 KB). Snapshots are left out; everything stays
   * in the persisted queue, so the next page load sends it again and the server
   * de-duplicates by id.
   */
  pendingForUnload(maxBytes = 48_000) {
    const out = [];
    let bytes = 2;
    for (const e of this.pending) {
      if (e.type === 'snapshot_capture') continue;
      const size = JSON.stringify(e).length + 1;
      if (bytes + size > maxBytes) break;
      out.push(e);
      bytes += size;
    }
    return out;
  }

  close() {
    this.closed = true;
    this.pending = [];
    this.#persist();
  }

  #persist() {
    this.store?.set(this.storageKey, this.pending);
  }
}
