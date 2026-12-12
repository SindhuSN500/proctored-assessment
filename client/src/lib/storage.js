// localStorage can throw (private mode, quota, disabled cookies). Telemetry and
// fallback caching must keep working in memory when that happens.
const memory = new Map();

export const safeStorage = {
  get(key, fallback = null) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw == null ? (memory.has(key) ? memory.get(key) : fallback) : JSON.parse(raw);
    } catch {
      return memory.has(key) ? memory.get(key) : fallback;
    }
  },
  set(key, value) {
    memory.set(key, value);
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* in-memory copy is enough to keep going */
    }
  },
  remove(key) {
    memory.delete(key);
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

export const keys = {
  token: 'pa.token',
  draft: (id) => `pa.draft.${id}`, // legacy single-language draft (read once, then removed)
  workspace: (id) => `pa.workspace.${id}`, // { language, drafts: { [language]: code } }
  queue: (id) => `pa.queue.${id}`,
  pendingSubmission: (id) => `pa.pendingSubmission.${id}`,
  loadedBefore: (id) => `pa.loaded.${id}`,
  reviewerKey: 'pa.reviewerKey',
  away: (id) => `pa.away.${id}`, // set when the candidate left the assessment page itself
  counts: (id) => `pa.counts.${id}`, // status-bar counters, kept across reloads
};
