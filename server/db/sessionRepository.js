import { transaction } from './database.js';

/**
 * Persistence for sessions and telemetry. This is the only module that knows
 * about SQL; services work with plain camelCase objects, so the store could be
 * swapped (e.g. for PostgreSQL or an in-memory map) without touching business rules.
 */
export function createSessionRepository(db) {
  const stmt = {
    insertSession: db.prepare(`
      INSERT INTO sessions (id, token_hash, candidate_name, candidate_email, consent_at, question_id, started_at, expires_at)
      VALUES (@id, @tokenHash, @name, @email, @consentAt, @questionId, @startedAt, @expiresAt)`),
    byId: db.prepare('SELECT * FROM sessions WHERE id = ?'),
    byTokenHash: db.prepare('SELECT * FROM sessions WHERE token_hash = ?'),
    openByEmail: db.prepare(`
      SELECT * FROM sessions WHERE candidate_email = ? AND submitted_at IS NULL AND expires_at + ? >= ?
      ORDER BY started_at DESC LIMIT 1`),
    all: db.prepare('SELECT * FROM sessions ORDER BY started_at DESC'),
    // Conditional update = atomic guard against concurrent double submits.
    finalize: db.prepare(`
      UPDATE sessions
         SET submitted_at = @submittedAt, submission_id = @submissionId, submission_reason = @reason,
             submission_timing = @timing, code = @code, language = @language, test_cases = @testCases
       WHERE id = @id AND submitted_at IS NULL`),
    insertEvent: db.prepare(`
      INSERT OR IGNORE INTO events (session_id, client_event_id, type, client_ts, server_ts, data)
      VALUES (@sessionId, @id, @type, @ts, @serverTs, @data)`),
    eventsFor: db.prepare('SELECT * FROM events WHERE session_id = ? ORDER BY COALESCE(client_ts, server_ts), id'),
    allEvents: db.prepare('SELECT * FROM events ORDER BY session_id, COALESCE(client_ts, server_ts), id'),
  };

  const insertEventsTx = (sessionId, events, serverTs) =>
    transaction(db, () => {
      let inserted = 0;
      for (const e of events) {
        const info = stmt.insertEvent.run({ sessionId, ...e, serverTs, data: JSON.stringify(e.data) });
        inserted += Number(info.changes);
      }
      return inserted;
    });

  return {
    createSession(s) {
      stmt.insertSession.run(s);
      return this.findById(s.id);
    },
    findById: (id) => toSession(stmt.byId.get(id)),
    findByTokenHash: (hash) => toSession(stmt.byTokenHash.get(hash)),
    findOpenByEmail: (email, graceMs, nowMs) => toSession(stmt.openByEmail.get(email, graceMs, nowMs)),
    listSessions: () => stmt.all.all().map(toSession),

    /** Returns true only for the request that actually finalized the session. */
    finalizeSubmission: (params) => Number(stmt.finalize.run(params).changes) === 1,

    /** Inserts events, ignoring duplicates (client retries). Returns number newly stored. */
    insertEvents: (sessionId, events, serverTs) => insertEventsTx(sessionId, events, serverTs),

    eventRowsFor: (sessionId) => stmt.eventsFor.all(sessionId),
    eventRowsBySession() {
      const map = new Map();
      for (const row of stmt.allEvents.all()) {
        if (!map.has(row.session_id)) map.set(row.session_id, []);
        map.get(row.session_id).push(row);
      }
      return map;
    },
  };
}

/** Never throws: an unreadable stored value is reported as no test cases. */
function parseTestCases(json) {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function toSession(row) {
  if (!row) return null;
  return {
    id: row.id,
    tokenHash: row.token_hash,
    name: row.candidate_name,
    email: row.candidate_email,
    consentAt: row.consent_at,
    questionId: row.question_id,
    startedAt: row.started_at,
    expiresAt: row.expires_at,
    submittedAt: row.submitted_at,
    submissionId: row.submission_id,
    submissionReason: row.submission_reason,
    submissionTiming: row.submission_timing,
    code: row.code,
    language: row.language ?? null,
    testCases: parseTestCases(row.test_cases),
  };
}