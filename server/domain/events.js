import { EVENT_TYPES, FACE_STATUS, KNOWN_EVENT_TYPES, LIMITS, PHONE_STATUS, SNAPSHOT_TRIGGERS } from '../../shared/constants.js';
import { isSupportedLanguage } from '../../shared/languages.js';

const ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Validates one client telemetry event. Returns { ok, event } or { ok:false, error }.
 * Only whitelisted fields are kept, so a tampered payload cannot smuggle extra data
 * into storage. `context.sessionId` (the authenticated session) lets snapshots
 * prove they were captured for this session.
 */
export function validateEvent(raw, context = {}) {
  if (!isPlainObject(raw)) return fail('event must be an object');
  const { id, type, ts, data = {} } = raw;

  if (typeof id !== 'string' || !ID_PATTERN.test(id)) return fail('id must be 8-64 url-safe chars');
  if (!KNOWN_EVENT_TYPES.has(type)) return fail(`unknown event type: ${String(type).slice(0, 40)}`);
  if (!Number.isFinite(ts) || ts <= 0) return fail('ts must be a positive epoch-ms number');
  if (!isPlainObject(data)) return fail('data must be an object');

  const clean = sanitizeData(type, data, context);
  if (clean.error) return fail(clean.error);

  return { ok: true, event: { id, type, ts: Math.round(ts), data: clean.data } };
}

// How the candidate left or came back: switching tab, switching window, or
// leaving the assessment page itself (reload, in-app link, closing the tab).
const FOCUS_REASONS = ['visibility', 'window', 'navigation'];

function sanitizeData(type, data, context) {
  switch (type) {
    case EVENT_TYPES.BLUR:
    case EVENT_TYPES.FOCUS: {
      const reason = FOCUS_REASONS.includes(data.reason) ? data.reason : 'window';
      return { data: { reason } };
    }
    case EVENT_TYPES.PASTE: {
      if (!Number.isInteger(data.length) || data.length < 0 || data.length > 10_000_000) {
        return { error: 'paste length must be a non-negative integer' };
      }
      return { data: { length: data.length, readable: data.readable !== false } };
    }
    case EVENT_TYPES.SNAPSHOT: {
      const { image, source } = data;
      if (typeof image !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(image)) {
        return { error: 'snapshot image must be a base64 image data URL' };
      }
      if (image.length > LIMITS.SNAPSHOT_MAX_CHARS) return { error: 'snapshot image too large' };
      // The frame is stamped with the first 8 characters of the session id; a
      // snapshot stamped for a different session is rejected.
      const session = typeof data.session === 'string' ? data.session.slice(0, 8) : undefined;
      if (session && context.sessionId && !context.sessionId.startsWith(session)) {
        return { error: 'snapshot belongs to another session' };
      }
      // Optional context: why it was taken, and how many faces were on camera.
      const trigger = Object.values(SNAPSHOT_TRIGGERS).includes(data.trigger) ? data.trigger : undefined;
      const faces = Number.isInteger(data.faces) && data.faces >= 0 && data.faces <= 20 ? data.faces : undefined;
      return {
        data: {
          image,
          source: source === 'webcam' ? 'webcam' : 'synthetic',
          ...(session ? { session } : {}),
          ...(trigger ? { trigger } : {}),
          ...(faces !== undefined ? { faces } : {}),
        },
      };
    }
    case EVENT_TYPES.RESUMED:
      return { data: {} };
    case EVENT_TYPES.FACE: {
      if (!Object.values(FACE_STATUS).includes(data.status)) return { error: 'face_status needs a known status' };
      const count = data.status === FACE_STATUS.UNAVAILABLE ? 0 : data.count;
      if (!Number.isInteger(count) || count < 0 || count > 20) return { error: 'face count must be an integer from 0 to 20' };
      const expected = { present: (n) => n === 1, missing: (n) => n === 0, multiple: (n) => n > 1, unavailable: () => true };
      if (!expected[data.status](count)) return { error: 'face count does not match status' };
      const reason = typeof data.reason === 'string' ? data.reason.slice(0, 40) : undefined;
      return { data: { status: data.status, count, ...(reason && data.status === FACE_STATUS.UNAVAILABLE ? { reason } : {}) } };
    }
    case EVENT_TYPES.PHONE: {
      if (!Object.values(PHONE_STATUS).includes(data.status)) return { error: 'phone_status needs a known status' };
      const score = Number.isFinite(data.score) ? Math.min(1, Math.max(0, Math.round(data.score * 100) / 100)) : null;
      return { data: { status: data.status, score } };
    }
    case EVENT_TYPES.LANGUAGE: {
      if (!isSupportedLanguage(data.from) || !isSupportedLanguage(data.to) || data.from === data.to) {
        return { error: 'language_change needs two different supported languages in from/to' };
      }
      return { data: { from: data.from, to: data.to } };
    }
    default:
      return { error: 'unsupported type' };
  }
}

/**
 * Turns a stored row back into an event. Never throws: rows with unreadable
 * JSON or an unknown type come back marked `corrupt` so the reviewer UI can
 * show a fallback indicator instead of crashing (UC-06).
 */
export function normalizeStoredEvent(row) {
  const base = {
    id: row?.client_event_id ?? `row-${row?.id ?? 'unknown'}`,
    type: typeof row?.type === 'string' ? row.type : 'unknown',
    clientTs: Number.isFinite(row?.client_ts) ? row.client_ts : null,
    serverTs: Number.isFinite(row?.server_ts) ? row.server_ts : null,
    data: {},
    corrupt: false,
  };
  let parsed;
  try {
    parsed = JSON.parse(row?.data ?? '{}');
  } catch {
    return { ...base, corrupt: true, corruptReason: 'unreadable payload' };
  }
  if (!isPlainObject(parsed)) return { ...base, corrupt: true, corruptReason: 'payload is not an object' };
  if (!KNOWN_EVENT_TYPES.has(base.type)) return { ...base, data: parsed, corrupt: true, corruptReason: 'unknown type' };
  if (base.clientTs == null && base.serverTs == null) {
    return { ...base, data: parsed, corrupt: true, corruptReason: 'missing timestamp' };
  }
  return { ...base, data: parsed };
}

const fail = (error) => ({ ok: false, error });
