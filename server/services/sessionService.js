import crypto from 'node:crypto';
import { LIMITS, QUESTION, SESSION_STATUS, SUBMISSION_TIMING } from '../../shared/constants.js';
import { classifySubmission, computeExpiresAt, effectiveStatus, isOpen } from '../../shared/timing.js';
import { normalizeStoredEvent, validateEvent } from '../domain/events.js';
import { aggregateFlags } from '../domain/flags.js';
import { badRequest, conflict, notFound, tooLarge, unauthorized } from './errors.js';
import { DEFAULT_LANGUAGE, isSupportedLanguage, LANGUAGES, LEGACY_LANGUAGE } from '../../shared/languages.js';
import { normalizeTestCases, TEST_CASE_LIMITS } from '../../shared/testCases.js';

/** Question payload sent to candidates: identical for every language. */
const questionView = () => ({
  id: QUESTION.id,
  title: QUESTION.title,
  statement: QUESTION.statement,
  inputFormat: QUESTION.inputFormat,
  outputFormat: QUESTION.outputFormat,
  constraints: QUESTION.constraints,
  samples: QUESTION.samples,
  languages: LANGUAGES.map(({ id, label }) => ({ id, label })),
  testCaseLimits: TEST_CASE_LIMITS,
  defaultLanguage: DEFAULT_LANGUAGE,
});

/** Language of a stored submission; rows from before multi-language support were JavaScript. */
const submittedLanguage = (s) => s.language ?? (s.submittedAt != null ? LEGACY_LANGUAGE : null);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

/**
 * All assessment business rules live here. The HTTP layer only translates
 * requests into calls on this service, which makes the rules testable with an
 * injected clock and an in-memory database.
 */
export function createSessionService({ repo, clock, config }) {
  const { durationMs, graceMs } = config;

  function candidateView(session) {
    const now = clock.now();
    return {
      sessionId: session.id,
      name: session.name,
      status: effectiveStatus(session, now, graceMs),
      startedAt: session.startedAt,
      expiresAt: session.expiresAt,
      serverNow: now,
      graceMs,
      submittedAt: session.submittedAt,
      question: questionView(),
    };
  }

  return {
    /** UC-01: validates identity + consent, then starts the authoritative clock. */
    start(input) {
      const name = typeof input?.name === 'string' ? input.name.trim() : '';
      const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
      const errors = {};
      if (!name) errors.name = 'Name is required';
      else if (name.length > LIMITS.NAME_MAX) errors.name = `Name must be at most ${LIMITS.NAME_MAX} characters`;
      if (!email) errors.email = 'Email is required';
      else if (email.length > LIMITS.EMAIL_MAX || !EMAIL_PATTERN.test(email)) errors.email = 'Email is not valid';
      if (input?.consent?.webcam !== true || input?.consent?.screen !== true) {
        errors.consent = 'Webcam and screen monitoring consent are both required';
      }
      if (Object.keys(errors).length) throw badRequest('Invalid onboarding details', errors);

      const now = clock.now();
      // Starting a second attempt would reset the 15 minutes, so it is refused while one is open.
      if (repo.findOpenByEmail(email, graceMs, now)) {
        throw conflict('active_session_exists', 'An assessment is already in progress for this email. Resume it from the original browser.');
      }

      const token = crypto.randomBytes(32).toString('base64url');
      const session = repo.createSession({
        id: crypto.randomUUID(),
        tokenHash: hashToken(token),
        name,
        email,
        consentAt: now,
        questionId: QUESTION.id,
        startedAt: now,
        expiresAt: computeExpiresAt(now, durationMs),
      });
      return { token, ...candidateView(session) };
    },

    authenticate(token) {
      if (typeof token !== 'string' || token.length < 20) throw unauthorized();
      const session = repo.findByTokenHash(hashToken(token));
      if (!session) throw unauthorized();
      return session;
    },

    current: (session) => candidateView(session),

    /** Accepts a batch of telemetry. Partial success: valid events are stored, invalid ones reported. */
    recordEvents(session, body) {
      const events = Array.isArray(body) ? body : body?.events;
      if (!Array.isArray(events)) throw badRequest('Body must be { events: [...] }');
      if (events.length > LIMITS.EVENTS_PER_BATCH) throw tooLarge(`At most ${LIMITS.EVENTS_PER_BATCH} events per batch`);

      const now = clock.now();
      if (!isOpen(session, now, graceMs)) {
        throw conflict('session_closed', 'Session is finalized or expired; telemetry is no longer accepted', {
          status: effectiveStatus(session, now, graceMs),
        });
      }

      const valid = [];
      const rejected = [];
      events.forEach((raw, index) => {
        const result = validateEvent(raw);
        if (result.ok) valid.push(result.event);
        else rejected.push({ index, error: result.error });
      });
      const stored = repo.insertEvents(session.id, valid, now);
      return { accepted: stored, duplicates: valid.length - stored, rejected };
    },

    /**
     * UC-04/UC-05: finalizes once. A retry carrying the same submissionId gets an
     * idempotent 200 replay (the first response may have been lost on a flaky
     * network); any other second attempt gets 409.
     */
    submit(session, input) {
      const code = input?.code;
      const language = input?.language;
      const submissionId = input?.submissionId;
      const reason = input?.reason === 'auto' ? 'auto' : 'manual';
      if (typeof code !== 'string') throw badRequest('code must be a string');
      if (code.length > LIMITS.CODE_MAX_CHARS) throw tooLarge(`code exceeds ${LIMITS.CODE_MAX_CHARS} characters`);
      if (!isSupportedLanguage(language)) {
        throw badRequest('language must be one of the supported languages', {
          language: `Expected one of: ${LANGUAGES.map((l) => l.id).join(', ')}`,
        });
      }
      const cases = normalizeTestCases(input?.testCases);
      if (!cases.ok) throw badRequest(cases.error, { testCases: cases.error });
      if (typeof submissionId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(submissionId)) {
        throw badRequest('submissionId (8-64 url-safe chars) is required for idempotency');
      }

      const replay = (s) => ({ replayed: true, result: submissionView(s) });
      if (session.submittedAt != null) {
        if (session.submissionId === submissionId) return replay(session);
        throw conflict('already_submitted', 'This assessment has already been submitted', submissionView(session));
      }

      const now = clock.now();
      const timing = classifySubmission({ expiresAt: session.expiresAt, graceMs, submittedAt: now });
      const won = repo.finalizeSubmission({
        id: session.id,
        submittedAt: now,
        submissionId,
        reason,
        timing,
        code,
        language,
        testCases: JSON.stringify(cases.testCases),
      });
      if (!won) {
        // Lost a race with a concurrent request: re-read and apply the same rules.
        const fresh = repo.findById(session.id);
        if (fresh.submissionId === submissionId) return replay(fresh);
        throw conflict('already_submitted', 'This assessment has already been submitted', submissionView(fresh));
      }
      return { replayed: false, result: submissionView(repo.findById(session.id)) };
    },

    listForReviewer() {
      const now = clock.now();
      const rowsBySession = repo.eventRowsBySession();
      return repo.listSessions().map((s) => {
        const events = (rowsBySession.get(s.id) ?? []).map(normalizeStoredEvent);
        const analysis = aggregateFlags({ session: s, events, nowMs: now });
        return {
          id: s.id,
          name: s.name,
          email: s.email,
          status: effectiveStatus(s, now, graceMs),
          startedAt: s.startedAt,
          expiresAt: s.expiresAt,
          submittedAt: s.submittedAt,
          submissionTiming: s.submissionTiming,
          language: submittedLanguage(s),
          currentLanguage: submittedLanguage(s) ?? analysis.lastSelectedLanguage ?? DEFAULT_LANGUAGE,
          testCaseCount: s.testCases.length,
          score: analysis.integrityScore,
          flaggedEventCount: analysis.flaggedEventCount,
          flags: analysis.flags.map(({ code, severity }) => ({ code, severity })),
        };
      });
    },

    detailForReviewer(id) {
      const s = repo.findById(id);
      if (!s) throw notFound('Session not found');
      const now = clock.now();
      const events = repo.eventRowsFor(id).map(normalizeStoredEvent);
      const analysis = aggregateFlags({ session: s, events, nowMs: now });
      return {
        id: s.id,
        name: s.name,
        email: s.email,
        status: effectiveStatus(s, now, graceMs),
        consentAt: s.consentAt,
        startedAt: s.startedAt,
        expiresAt: s.expiresAt,
        submittedAt: s.submittedAt,
        submissionReason: s.submissionReason,
        submissionTiming: s.submissionTiming,
        question: { id: QUESTION.id, title: QUESTION.title },
        code: s.code,
        language: submittedLanguage(s),
        currentLanguage: submittedLanguage(s) ?? analysis.lastSelectedLanguage ?? DEFAULT_LANGUAGE,
        testCases: s.testCases,
        score: analysis.integrityScore,
        flaggedEventCount: analysis.flaggedEventCount,
        flags: analysis.flags,
        stats: analysis.stats,
        awayIntervals: analysis.awayIntervals,
        events,
      };
    },
  };
}

function submissionView(s) {
  return {
    sessionId: s.id,
    status: SESSION_STATUS.SUBMITTED,
    submittedAt: s.submittedAt,
    submissionReason: s.submissionReason,
    submissionTiming: s.submissionTiming,
    language: submittedLanguage(s),
    testCaseCount: s.testCases.length,
    late: s.submissionTiming === SUBMISSION_TIMING.LATE,
  };
}
