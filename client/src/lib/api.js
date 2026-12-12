export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.details = body?.error?.details;
  }
}

/** Network failures surface as ApiError with status 0 so callers can tell "offline" from "rejected". */
async function request(path, { method = 'GET', body, token, reviewerKey } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (reviewerKey) headers['x-reviewer-key'] = reviewerKey;

  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, { error: { code: 'network_error', message: 'Network unavailable' } });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data);
  return { status: res.status, data };
}

export const api = {
  start: (payload) => request('/api/sessions/start', { method: 'POST', body: payload }),
  current: (token) => request('/api/sessions/current', { token }),
  submit: (token, payload) => request('/api/sessions/submit', { method: 'POST', body: payload, token }),
  listSessions: (reviewerKey) => request('/api/reviewer/sessions', { reviewerKey }),
  getSession: (reviewerKey, id) => request(`/api/reviewer/sessions/${encodeURIComponent(id)}`, { reviewerKey }),
  listQuestions: (reviewerKey) => request('/api/reviewer/questions', { reviewerKey }),
  getQuestion: (reviewerKey, id) => request(`/api/reviewer/questions/${encodeURIComponent(id)}`, { reviewerKey }),
  createQuestion: (reviewerKey, body) => request('/api/reviewer/questions', { method: 'POST', body, reviewerKey }),
  updateQuestion: (reviewerKey, id, body) => request(`/api/reviewer/questions/${encodeURIComponent(id)}`, { method: 'PUT', body, reviewerKey }),
  setQuestionActive: (reviewerKey, id, active) =>
    request(`/api/reviewer/questions/${encodeURIComponent(id)}`, { method: 'PATCH', body: { active }, reviewerKey }),
  deleteQuestion: (reviewerKey, id) => request(`/api/reviewer/questions/${encodeURIComponent(id)}`, { method: 'DELETE', reviewerKey }),

  /**
   * Fire-and-forget send while the page is unloading: `keepalive` lets the
   * request finish after the tab closes or navigates. Never throws.
   */
  sendEventsOnUnload: (token, events) => {
    if (!events.length) return;
    try {
      fetch('/api/sessions/events', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ events }),
      }).catch(() => {});
    } catch {
      /* the persisted queue will send it on the next visit */
    }
  },

  /** Transport for TelemetryQueue: resolves to { ok, status } and rejects only on network failure. */
  sendEvents: async (token, events) => {
    const res = await fetch('/api/sessions/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ events }),
    });
    return { ok: res.ok, status: res.status };
  },
};
