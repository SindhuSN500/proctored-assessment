import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../server/app.js';
import { openDatabase } from '../../server/db/database.js';
import { EVENT_TYPES, QUESTION } from '../../shared/constants.js';
import { LANGUAGES } from '../../shared/languages.js';

const T0 = 1_750_000_000_000;
const MIN = 60_000;
const KEY = 'test-reviewer-key';
const candidate = { name: 'Ana Ruiz', email: 'Ana@Example.com', consent: { webcam: true, screen: true } };

let db;
let clock;
let app;

beforeEach(() => {
  db = openDatabase(':memory:');
  clock = { t: T0, now() { return this.t; }, advance(ms) { this.t += ms; } };
  app = createApp({ db, clock, config: { reviewerKey: KEY, graceMs: 30_000 } });
});

const start = (body = candidate) => request(app).post('/api/sessions/start').send(body);
const events = (token, list) => request(app).post('/api/sessions/events').set('Authorization', `Bearer ${token}`).send({ events: list });
// Existing cases submit Java unless they say otherwise; `submitRaw` sends the body untouched.
const submitRaw = (token, body) => request(app).post('/api/sessions/submit').set('Authorization', `Bearer ${token}`).send(body);
const submit = (token, body) => submitRaw(token, { language: 'java', ...body });
const reviewer = (path) => request(app).get(`/api/reviewer${path}`).set('x-reviewer-key', KEY);
let seq = 0;
const ev = (type, offsetMs, data) => ({ id: `evt-test-${String(++seq).padStart(4, '0')}`, type, ts: T0 + offsetMs, ...(data && { data }) });
async function startedSession(body) {
  const res = await start(body);
  expect(res.status).toBe(201);
  return res.body;
}

describe('UC-01 session initialization', () => {
  it('starts a 15:00 session on the server clock and issues a token', async () => {
    const res = await start();
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'in_progress', startedAt: T0, expiresAt: T0 + 15 * MIN, serverNow: T0, name: 'Ana Ruiz' });
    expect(res.body.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(res.body.question.statement).toBeTruthy();
    expect(res.body.question.defaultLanguage).toBe('java');
    expect(res.body.question.languages.map((l) => l.id)).toEqual(['java', 'python', 'c', 'cpp', 'javascript', 'csharp']);
  });

  it('stores only a hash of the token', async () => {
    const { token } = await startedSession();
    const row = db.prepare('SELECT token_hash FROM sessions').get();
    expect(row.token_hash).not.toBe(token);
    expect(row.token_hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it.each([
    ['empty name', { ...candidate, name: '' }, 'name'],
    ['whitespace name', { ...candidate, name: '   ' }, 'name'],
    ['empty email', { ...candidate, email: '' }, 'email'],
    ['invalid email', { ...candidate, email: 'not-an-email' }, 'email'],
    ['missing consent', { name: 'A', email: 'a@b.co' }, 'consent'],
    ['partial consent', { ...candidate, consent: { webcam: true, screen: false } }, 'consent'],
    ['truthy-but-not-true consent', { ...candidate, consent: { webcam: 'yes', screen: 1 } }, 'consent'],
  ])('rejects %s with 400 and starts no clock', async (_n, body, field) => {
    const res = await start(body);
    expect(res.status).toBe(400);
    expect(res.body.error.details).toHaveProperty(field);
    expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n).toBe(0);
  });

  it('refuses a second open attempt for the same email (would reset the timer)', async () => {
    await startedSession();
    const res = await start({ ...candidate, email: 'ana@example.com' }); // case-insensitive
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('active_session_exists');
  });

  it('allows a new attempt once the previous one has closed', async () => {
    await startedSession();
    clock.advance(16 * MIN);
    expect((await start()).status).toBe(201);
  });

  it('resumes the same deadline on refresh via /current', async () => {
    const { token, expiresAt } = await startedSession();
    clock.advance(5 * MIN);
    const res = await request(app).get('/api/sessions/current').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ expiresAt, serverNow: T0 + 5 * MIN, status: 'in_progress' });
  });
});

describe('authentication', () => {
  it.each([
    ['no header', undefined],
    ['wrong scheme', 'Basic abc'],
    ['unknown token', 'Bearer ' + 'x'.repeat(43)],
  ])('candidate endpoints reject %s', async (_n, header) => {
    const req = request(app).post('/api/sessions/events').send({ events: [] });
    if (header) req.set('Authorization', header);
    expect((await req).status).toBe(401);
  });

  it('reviewer endpoints require the reviewer key', async () => {
    expect((await request(app).get('/api/reviewer/sessions')).status).toBe(401);
    expect((await request(app).get('/api/reviewer/sessions').set('x-reviewer-key', 'wrong')).status).toBe(401);
    expect((await reviewer('/sessions')).status).toBe(200);
  });

  it('a candidate token cannot read reviewer data', async () => {
    const { token } = await startedSession();
    const res = await request(app).get('/api/reviewer/sessions').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });
});

describe('UC-02 / UC-03 telemetry', () => {
  it('stores blur/focus pairs and paste lengths', async () => {
    const { token, sessionId } = await startedSession();
    const res = await events(token, [
      ev(EVENT_TYPES.BLUR, 1000, { reason: 'visibility' }),
      ev(EVENT_TYPES.FOCUS, 4000, { reason: 'visibility' }),
      ev(EVENT_TYPES.PASTE, 5000, { length: 42 }),
      ev(EVENT_TYPES.PASTE, 6000, { length: 0 }), // zero-length paste is valid
    ]);
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ accepted: 4, duplicates: 0, rejected: [] });

    const detail = (await reviewer(`/sessions/${sessionId}`)).body;
    expect(detail.events.map((e) => e.type)).toEqual([EVENT_TYPES.BLUR, EVENT_TYPES.FOCUS, EVENT_TYPES.PASTE, EVENT_TYPES.PASTE]);
    expect(detail.awayIntervals).toEqual([{ start: T0 + 1000, end: T0 + 4000 }]);
    expect(detail.events[2].data).toEqual({ length: 42, readable: true });
  });

  it('de-duplicates retried batches by client event id', async () => {
    const { token } = await startedSession();
    const batch = [ev(EVENT_TYPES.BLUR, 1000), ev(EVENT_TYPES.FOCUS, 2000)];
    await events(token, batch);
    const again = await events(token, batch);
    expect(again.body).toEqual({ accepted: 0, duplicates: 2, rejected: [] });
  });

  it('accepts valid events and reports invalid ones in the same batch (tampering)', async () => {
    const { token, sessionId } = await startedSession();
    const res = await events(token, [
      ev(EVENT_TYPES.BLUR, 1000),
      { id: 'evt-bad-type-1', type: 'admin_override', ts: T0 },
      { ...ev(EVENT_TYPES.PASTE, 2000), data: { length: -5 } },
      { ...ev(EVENT_TYPES.PASTE, 3000), data: { length: 7, pastedText: 'leak', isAdmin: true } },
    ]);
    expect(res.body.accepted).toBe(2);
    expect(res.body.rejected.map((r) => r.index)).toEqual([1, 2]);
    const stored = db.prepare("SELECT data FROM events WHERE session_id = ? AND type = 'clipboard_paste'").get(sessionId);
    expect(JSON.parse(stored.data)).toEqual({ length: 7, readable: true });
  });

  it('rejects a non-array body, an oversized batch and malformed JSON', async () => {
    const { token } = await startedSession();
    expect((await request(app).post('/api/sessions/events').set('Authorization', `Bearer ${token}`).send({ events: 'x' })).status).toBe(400);
    const big = Array.from({ length: 201 }, (_, i) => ev(EVENT_TYPES.BLUR, i));
    expect((await events(token, big)).status).toBe(413);
    const malformed = await request(app)
      .post('/api/sessions/events')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json')
      .send('{"events": [');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('malformed_json');
  });

  it('stops accepting telemetry once the session is closed', async () => {
    const { token } = await startedSession();
    await submit(token, { code: 'x', submissionId: 'sub-00000001' });
    const res = await events(token, [ev(EVENT_TYPES.BLUR, 1000)]);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('session_closed');
  });

  it('still accepts telemetry inside the grace window, not after', async () => {
    const { token } = await startedSession();
    clock.advance(15 * MIN + 20_000);
    expect((await events(token, [ev(EVENT_TYPES.BLUR, 1000)])).status).toBe(202);
    clock.advance(20_000);
    expect((await events(token, [ev(EVENT_TYPES.FOCUS, 2000)])).status).toBe(409);
  });
});

describe('UC-04 authoritative timing', () => {
  it.each([
    [14 * MIN, 'on_time', false],
    [15 * MIN + 10_000, 'within_grace', false],
    [16 * MIN, 'late', true],
  ])('submission at +%ims is %s', async (elapsed, timing, late) => {
    const { token, sessionId } = await startedSession();
    clock.advance(elapsed);
    const res = await submit(token, { code: 'answer', submissionId: 'sub-timing-01', reason: 'auto' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ submissionTiming: timing, late, submissionReason: 'auto' });
    const flags = (await reviewer(`/sessions/${sessionId}`)).body.flags.map((f) => f.code);
    expect(flags.includes('late_submission')).toBe(late);
  });

  it('ignores any client-supplied timestamps or status on submit', async () => {
    const { token } = await startedSession();
    clock.advance(20 * MIN);
    const res = await submit(token, { code: 'x', submissionId: 'sub-tamper-1', submittedAt: T0, status: 'on_time', late: false });
    expect(res.body.late).toBe(true);
    expect(res.body.submittedAt).toBe(T0 + 20 * MIN);
  });

  it('marks unsubmitted sessions as expired after the grace window', async () => {
    const { sessionId } = await startedSession();
    clock.advance(15 * MIN + 30_000);
    expect((await reviewer(`/sessions/${sessionId}`)).body.status).toBe('in_progress');
    clock.advance(1);
    expect((await reviewer(`/sessions/${sessionId}`)).body.status).toBe('expired');
  });

  it('validates the submission payload', async () => {
    const { token } = await startedSession();
    expect((await submit(token, { code: 1, submissionId: 'sub-00000001' })).status).toBe(400);
    expect((await submit(token, { code: 'x' })).status).toBe(400);
    expect((await submit(token, { code: 'x'.repeat(100_001), submissionId: 'sub-00000001' })).status).toBe(413);
  });
});

describe('UC-05 double submit prevention', () => {
  it('replays the same submissionId with 200 and rejects a different one with 409', async () => {
    const { token } = await startedSession();
    const first = await submit(token, { code: 'v1', submissionId: 'sub-first-01' });
    expect(first.status).toBe(201);
    const retry = await submit(token, { code: 'v1', submissionId: 'sub-first-01' });
    expect(retry.status).toBe(200);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.body).toEqual(first.body);
    const other = await submit(token, { code: 'v2', submissionId: 'sub-other-02' });
    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe('already_submitted');
  });

  it('keeps the first code when hammered concurrently', async () => {
    const { token, sessionId } = await startedSession();
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => submit(token, { code: `attempt ${i}`, submissionId: `sub-race-${String(i).padStart(4, '0')}` })),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(7);
    const winner = results.find((r) => r.status === 201);
    const detail = (await reviewer(`/sessions/${sessionId}`)).body;
    expect(detail.submittedAt).toBe(winner.body.submittedAt);
  });

  it('rejects a second submit after the deadline too', async () => {
    const { token } = await startedSession();
    await submit(token, { code: 'v1', submissionId: 'sub-first-01' });
    clock.advance(30 * MIN);
    expect((await submit(token, { code: 'v2', submissionId: 'sub-later-02' })).status).toBe(409);
  });
});

describe('UC-06 reviewer views', () => {
  it('lists attempts with status, score and flagged counts', async () => {
    const a = await startedSession();
    const b = await startedSession({ ...candidate, email: 'bo@example.com', name: 'Bo' });
    await events(a.token, [
      ...Array.from({ length: 4 }, (_, i) => [ev(EVENT_TYPES.BLUR, i * 2000 + 100), ev(EVENT_TYPES.FOCUS, i * 2000 + 900)]).flat(),
      ev(EVENT_TYPES.PASTE, 9000, { length: 300 }),
    ]);
    await submit(a.token, { code: 'x', submissionId: 'sub-a-000001' });

    const { sessions } = (await reviewer('/sessions')).body;
    const byId = Object.fromEntries(sessions.map((s) => [s.id, s]));
    expect(byId[a.sessionId]).toMatchObject({ status: 'submitted', flaggedEventCount: 5 });
    expect(byId[a.sessionId].flags.map((f) => f.code)).toEqual(expect.arrayContaining(['excessive_tab_switches', 'large_paste']));
    expect(byId[a.sessionId].score).toBeLessThan(100);
    expect(byId[b.sessionId]).toMatchObject({ status: 'in_progress', flaggedEventCount: 0, score: 100 });
    expect(sessions[0]).not.toHaveProperty('code'); // list stays light
  });

  it('returns 404 for an unknown session', async () => {
    expect((await reviewer('/sessions/does-not-exist')).status).toBe(404);
  });

  it('renders corrupt stored telemetry as flagged items instead of failing', async () => {
    const { token, sessionId } = await startedSession();
    await events(token, [ev(EVENT_TYPES.BLUR, 1000)]);
    const insert = db.prepare('INSERT INTO events (session_id, client_event_id, type, client_ts, server_ts, data) VALUES (?, ?, ?, ?, ?, ?)');
    insert.run(sessionId, 'evt-corrupt-1', EVENT_TYPES.PASTE, T0 + 2000, T0 + 2000, '{broken json');
    insert.run(sessionId, 'evt-corrupt-2', 'from_the_future', T0 + 3000, T0 + 3000, '{}');

    const res = await reviewer(`/sessions/${sessionId}`);
    expect(res.status).toBe(200);
    expect(res.body.events.filter((e) => e.corrupt)).toHaveLength(2);
    expect(res.body.flags.map((f) => f.code)).toContain('corrupt_telemetry');
    expect((await reviewer('/sessions')).status).toBe(200);
  });

  it('unknown API routes return JSON 404', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
  });
});

describe('multi-language submissions', () => {
  it.each(LANGUAGES.map((l) => l.id))('stores and returns the %s submission', async (language) => {
    const { token, sessionId } = await startedSession({ ...candidate, email: `${language}@example.com` });
    const code = `// solution in ${language}`;
    const res = await submit(token, { code, language, submissionId: `sub-lang-${language}` });
    expect(res.status).toBe(201);
    expect(res.body.language).toBe(language);
    const detail = (await reviewer(`/sessions/${sessionId}`)).body;
    expect(detail).toMatchObject({ language, code });
    const row = (await reviewer('/sessions')).body.sessions.find((x) => x.id === sessionId);
    expect(row.language).toBe(language);
  });

  it.each([
    ['missing', undefined],
    ['unsupported', 'ruby'],
    ['wrong case', 'Java'],
    ['display label instead of id', 'C++'],
    ['non-string', 7],
  ])('rejects a %s language with 400 and keeps the session open', async (_n, language) => {
    const { token, sessionId } = await startedSession();
    const res = await submitRaw(token, { code: 'x', language, submissionId: 'sub-badlang-01' });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toHaveProperty('language');
    expect((await reviewer(`/sessions/${sessionId}`)).body.status).toBe('in_progress');
    // A valid retry still works afterwards.
    expect((await submit(token, { code: 'x', language: 'python', submissionId: 'sub-badlang-02' })).status).toBe(201);
  });

  it('auto-submission at expiry keeps the selected language and code', async () => {
    const { token, sessionId } = await startedSession();
    clock.advance(15 * MIN + 5_000);
    const res = await submit(token, { code: 'int main() { return 0; }', language: 'cpp', reason: 'auto', submissionId: 'sub-auto-cpp-1' });
    expect(res.body).toMatchObject({ submissionReason: 'auto', submissionTiming: 'within_grace', language: 'cpp' });
    expect((await reviewer(`/sessions/${sessionId}`)).body).toMatchObject({ language: 'cpp', code: 'int main() { return 0; }' });
  });

  it('an idempotent replay returns the language of the first submission', async () => {
    const { token } = await startedSession();
    await submit(token, { code: 'print(1)', language: 'python', submissionId: 'sub-replay-py1' });
    const replay = await submit(token, { code: 'print(1)', language: 'python', submissionId: 'sub-replay-py1' });
    expect(replay.status).toBe(200);
    expect(replay.body.language).toBe('python');
    const other = await submit(token, { code: 'class A {}', language: 'java', submissionId: 'sub-replay-jv2' });
    expect(other.status).toBe(409);
    expect(other.body.error.details.language).toBe('python');
  });

  it('records language switches as telemetry without flagging them or touching the clock', async () => {
    const { token, sessionId, expiresAt } = await startedSession();
    const res = await events(token, [
      ev(EVENT_TYPES.LANGUAGE, 1000, { from: 'java', to: 'python' }),
      ev(EVENT_TYPES.LANGUAGE, 2000, { from: 'python', to: 'csharp' }),
      ev(EVENT_TYPES.LANGUAGE, 3000, { from: 'java', to: 'kotlin' }),
      ev(EVENT_TYPES.LANGUAGE, 4000, { from: 'java', to: 'java' }),
    ]);
    expect(res.body.accepted).toBe(2);
    expect(res.body.rejected.map((r) => r.index)).toEqual([2, 3]);

    const detail = (await reviewer(`/sessions/${sessionId}`)).body;
    expect(detail.expiresAt).toBe(expiresAt);
    expect(detail.flags).toEqual([]);
    expect(detail.stats.languageSwitches).toBe(2);
    expect(detail.language).toBeNull(); // nothing submitted yet
    expect(detail.currentLanguage).toBe('csharp');
    expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n).toBe(1);
  });

  it('defaults the current language to Java before any switch', async () => {
    const { sessionId } = await startedSession();
    const row = (await reviewer('/sessions')).body.sessions.find((x) => x.id === sessionId);
    expect(row).toMatchObject({ language: null, currentLanguage: 'java' });
  });

  it('reads pre-migration submissions (NULL language) as JavaScript', async () => {
    const { token, sessionId } = await startedSession();
    await submit(token, { code: 'function twoSum() {}', submissionId: 'sub-legacy-01' });
    db.prepare('UPDATE sessions SET language = NULL WHERE id = ?').run(sessionId);
    expect((await reviewer(`/sessions/${sessionId}`)).body.language).toBe('javascript');
  });
});

describe('live camera tracking telemetry', () => {
  it('stores face and phone events, and the reviewer sees flags and stats', async () => {
    const { token, sessionId } = await startedSession();
    const res = await events(token, [
      ev(EVENT_TYPES.FACE, 1000, { status: 'present', count: 1 }),
      ev(EVENT_TYPES.FACE, 5000, { status: 'multiple', count: 2 }),
      ev(EVENT_TYPES.FACE, 9000, { status: 'present', count: 1 }),
      ev(EVENT_TYPES.PHONE, 12000, { status: 'visible', score: 0.77 }),
      ev(EVENT_TYPES.PHONE, 16000, { status: 'gone' }),
      ev(EVENT_TYPES.FACE, 20000, { status: 'present', count: 2 }), // contradictory: rejected
    ]);
    expect(res.body.accepted).toBe(5);
    expect(res.body.rejected.map((r) => r.index)).toEqual([5]);

    clock.advance(60_000);
    const detail = (await reviewer(`/sessions/${sessionId}`)).body;
    expect(detail.flags.map((f) => f.code)).toEqual(expect.arrayContaining(['phone_detected', 'multiple_faces']));
    expect(detail.stats).toMatchObject({ cameraTracking: 'active', multipleFaceEvents: 1, phoneDetections: 1 });
    const row = (await reviewer('/sessions')).body.sessions.find((s) => s.id === sessionId);
    expect(row.flags.map((f) => f.code)).toEqual(expect.arrayContaining(['phone_detected', 'multiple_faces']));
  });

  it('records when camera tracking is unavailable', async () => {
    const { token, sessionId } = await startedSession();
    await events(token, [ev(EVENT_TYPES.FACE, 1000, { status: 'unavailable', reason: 'no_camera' })]);
    const detail = (await reviewer(`/sessions/${sessionId}`)).body;
    expect(detail.stats.cameraTracking).toBe('unavailable');
    expect(detail.flags).toEqual([expect.objectContaining({ code: 'camera_tracking_unavailable', severity: 'low' })]);
  });
});

describe('problem test cases', () => {
  const hidden = QUESTION.testCases.filter((t) => t.visibility === 'hidden');

  it('candidates get only the sample test cases, never the hidden ones', async () => {
    const started = await start();
    const current = await request(app).get('/api/sessions/current').set('Authorization', `Bearer ${started.body.token}`);
    for (const body of [started.body, current.body]) {
      expect(body.question.samples).toEqual([
        { input: '4\n2 7 11 15\n9', output: '0 1', explanation: expect.any(String) },
        { input: '3\n3 2 4\n6', output: '1 2', explanation: expect.any(String) },
      ]);
      expect(body.question).not.toHaveProperty('testCases');
      const raw = JSON.stringify(body);
      expect(raw).not.toMatch(/hidden/i);
      hidden.forEach((t) => expect(raw).not.toContain(JSON.stringify(t.input).slice(1, -1)));
    }
  });

  it('reviewers get every test case, sample and hidden', async () => {
    const { sessionId } = await startedSession();
    const detail = (await reviewer(`/sessions/${sessionId}`)).body;
    expect(detail.problemTestCases).toEqual(QUESTION.testCases);
    expect(detail.problemTestCases.filter((t) => t.visibility === 'hidden').length).toBe(hidden.length);
  });

  it('the roster stays light and does not repeat the test cases', async () => {
    await startedSession();
    expect((await reviewer('/sessions')).body.sessions[0]).not.toHaveProperty('problemTestCases');
  });
});

describe('happy path: start → focus switch → paste → submit → reviewer', () => {
  it('produces a consistent audit record', async () => {
    const { token, sessionId, expiresAt } = await startedSession();
    clock.advance(30_000);
    await events(token, [ev(EVENT_TYPES.SNAPSHOT, 30_000, { image: 'data:image/jpeg;base64,AAAA', source: 'synthetic' })]);
    clock.advance(30_000);
    await events(token, [ev(EVENT_TYPES.BLUR, 61_000), ev(EVENT_TYPES.FOCUS, 64_000), ev(EVENT_TYPES.PASTE, 70_000, { length: 12 })]);
    const code = 'function twoSum(nums, target) { return [0, 1]; }';
    const sub = await submit(token, { code, submissionId: 'sub-happy-001' });
    expect(sub.status).toBe(201);

    const detail = (await reviewer(`/sessions/${sessionId}`)).body;
    expect(detail).toMatchObject({
      status: 'submitted',
      code,
      expiresAt,
      submissionTiming: 'on_time',
      stats: { tabSwitches: 1, pastes: 1, largePastes: 0, snapshots: 1, awayMs: 3000 },
    });
    expect(detail.flags).toEqual([]);
    expect(detail.events.map((e) => e.type)).toEqual([EVENT_TYPES.SNAPSHOT, EVENT_TYPES.BLUR, EVENT_TYPES.FOCUS, EVENT_TYPES.PASTE]);
  });
});

describe('integrity telemetry is never lost at submit (BUG-15)', () => {
  const tinyJpeg = 'data:image/jpeg;base64,/9j/4AAQ';

  it('stores the events sent with the submission before finalizing, and the reviewer sees them', async () => {
    const { token, sessionId } = await startedSession();
    const unsent = [
      ev(EVENT_TYPES.BLUR, 10_000, { reason: 'visibility' }),
      ev(EVENT_TYPES.FOCUS, 11_000, { reason: 'visibility' }),
      ev(EVENT_TYPES.PASTE, 12_000, { length: 150 }),
      ev(EVENT_TYPES.SNAPSHOT, 30_000, { image: tinyJpeg, source: 'synthetic', session: sessionId.slice(0, 8) }),
    ];
    const res = await submit(token, { code: 'x', submissionId: 'sub-carry-001', events: unsent });
    expect(res.status).toBe(201);

    const detail = await reviewer(`/sessions/${sessionId}`);
    const types = detail.body.events.map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(unsent.map((e) => e.type)));
    expect(detail.body.stats).toMatchObject({ tabSwitches: 1, pastes: 1, largePastes: 1, snapshots: 1 });
    expect(detail.body.flags).toContainEqual(expect.objectContaining({ code: 'large_paste' }));
  });

  it('a replayed submit with the same id stores nothing twice and returns the same body', async () => {
    const { token, sessionId } = await startedSession();
    const unsent = [ev(EVENT_TYPES.BLUR, 5_000, { reason: 'window' }), ev(EVENT_TYPES.FOCUS, 6_000, { reason: 'window' })];
    const first = await submit(token, { code: 'x', submissionId: 'sub-carry-002', events: unsent });
    const again = await submit(token, { code: 'x', submissionId: 'sub-carry-002', events: unsent });
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    const detail = await reviewer(`/sessions/${sessionId}`);
    expect(detail.body.events.filter((e) => e.type.startsWith('integrity_'))).toHaveLength(2);
  });

  it('events already sent and re-sent with the submission are de-duplicated', async () => {
    const { token, sessionId } = await startedSession();
    const blur = ev(EVENT_TYPES.BLUR, 5_000, { reason: 'visibility' });
    expect((await events(token, [blur])).status).toBe(202);
    await submit(token, { code: 'x', submissionId: 'sub-carry-003', events: [blur] });
    const detail = await reviewer(`/sessions/${sessionId}`);
    expect(detail.body.stats.tabSwitches).toBe(1);
  });

  it('rejects a malformed events field on submit without finalizing', async () => {
    const { token } = await startedSession();
    expect((await submit(token, { code: 'x', submissionId: 'sub-carry-004', events: 'nope' })).status).toBe(400);
    expect((await submit(token, { code: 'x', submissionId: 'sub-carry-005' })).status).toBe(201);
  });

  it('a snapshot stamped with another session is rejected, not stored against this one', async () => {
    const { token, sessionId } = await startedSession();
    const foreign = ev(EVENT_TYPES.SNAPSHOT, 30_000, { image: tinyJpeg, source: 'synthetic', session: 'zzzz9999' });
    await events(token, [foreign]);
    const detail = await reviewer(`/sessions/${sessionId}`);
    expect(detail.body.events.filter((e) => e.type === EVENT_TYPES.SNAPSHOT && !e.corrupt)).toHaveLength(0);
  });

  it('records leaving the page as a navigation switch that counts toward the flag', async () => {
    const { token, sessionId } = await startedSession();
    const list = [];
    for (let i = 0; i < 4; i++) {
      list.push(ev(EVENT_TYPES.BLUR, 10_000 + i * 4_000, { reason: 'navigation' }));
      list.push(ev(EVENT_TYPES.FOCUS, 12_000 + i * 4_000, { reason: 'navigation' }));
    }
    await events(token, list);
    const detail = await reviewer(`/sessions/${sessionId}`);
    expect(detail.body.stats.tabSwitches).toBe(4);
    expect(detail.body.flags).toContainEqual(expect.objectContaining({ code: 'excessive_tab_switches' }));
  });
});

describe('reviewer roster shows activity counts', () => {
  it('lists tab switches, pastes and snapshots per attempt', async () => {
    const { token, sessionId } = await startedSession();
    await events(token, [
      ev(EVENT_TYPES.BLUR, 5_000, { reason: 'visibility' }),
      ev(EVENT_TYPES.FOCUS, 6_000, { reason: 'visibility' }),
      ev(EVENT_TYPES.PASTE, 7_000, { length: 20 }),
      ev(EVENT_TYPES.SNAPSHOT, 8_000, { image: 'data:image/jpeg;base64,/9j/4AAQ', source: 'webcam', session: sessionId.slice(0, 8) }),
    ]);
    const { body } = await reviewer('/sessions');
    expect(body.sessions.find((s) => s.id === sessionId)).toMatchObject({ tabSwitches: 1, pastes: 1, snapshots: 1 });
  });
});

describe('multiple faces raise flagged events with an evidence snapshot', () => {
  it('stores the evidence snapshot and flags the extra face for the reviewer', async () => {
    const { token, sessionId } = await startedSession();
    await events(token, [
      ev(EVENT_TYPES.FACE, 2_000, { status: 'present', count: 1 }),
      ev(EVENT_TYPES.FACE, 10_000, { status: 'multiple', count: 2 }),
      ev(EVENT_TYPES.SNAPSHOT, 11_500, { image: 'data:image/jpeg;base64,/9j/4AAQ', source: 'webcam', session: sessionId.slice(0, 8), trigger: 'multiple_faces', faces: 2 }),
      ev(EVENT_TYPES.FACE, 15_000, { status: 'present', count: 1 }),
    ]);
    const roster = (await reviewer('/sessions')).body.sessions.find((s) => s.id === sessionId);
    expect(roster.flags).toContainEqual({ code: 'multiple_faces', severity: 'high' });
    expect(roster.flaggedEventCount).toBe(1);

    const detail = (await reviewer(`/sessions/${sessionId}`)).body;
    const shot = detail.events.find((e) => e.type === EVENT_TYPES.SNAPSHOT);
    expect(shot.data).toMatchObject({ trigger: 'multiple_faces', faces: 2 });
    expect(detail.stats).toMatchObject({ multipleFaceEvents: 1, evidenceSnapshots: 1 });
  });
});

describe('question bank', () => {
  const q = (over = {}) => ({
    title: 'Reverse a string',
    statement: 'Read a line and print it reversed.',
    inputFormat: 'Line 1: a string `s`',
    outputFormat: 'Print `s` reversed.',
    constraints: '1 ≤ |s| ≤ 1000',
    durationMinutes: 20,
    testCases: [
      { visibility: 'sample', input: 'abc', output: 'cba', checks: 'simple' },
      { visibility: 'hidden', input: 'a', output: 'a' },
    ],
    ...over,
  });
  const create = (body) => request(app).post('/api/reviewer/questions').set('x-reviewer-key', KEY).send(body);
  const put = (id, body) => request(app).put(`/api/reviewer/questions/${id}`).set('x-reviewer-key', KEY).send(body);
  const patch = (id, body) => request(app).patch(`/api/reviewer/questions/${id}`).set('x-reviewer-key', KEY).send(body);
  const del = (id) => request(app).delete(`/api/reviewer/questions/${id}`).set('x-reviewer-key', KEY);

  it('starts with the built-in question, and every question needs the reviewer key', async () => {
    const res = await reviewer('/questions');
    expect(res.body.questions.map((x) => [x.id, x.active, x.durationMinutes])).toEqual([[QUESTION.id, true, 15]]);
    expect((await request(app).get('/api/reviewer/questions')).status).toBe(401);
    expect((await request(app).post('/api/reviewer/questions').send(q())).status).toBe(401);
  });

  it('creates a question, normalizing lines, and reports field errors', async () => {
    const res = await create(q());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ title: 'Reverse a string', inputFormat: ['Line 1: a string `s`'], constraints: ['1 ≤ |s| ≤ 1000'], durationMinutes: 20, active: true, attempts: 0 });
    expect(res.body.testCases.map((t) => t.visibility)).toEqual(['sample', 'hidden']);

    const bad = await create({ title: '', statement: '', inputFormat: '', outputFormat: '', durationMinutes: 500, testCases: [{ visibility: 'hidden', input: '1', output: '1' }] });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.details).sort()).toEqual(['durationMinutes', 'inputFormat', 'outputFormat', 'statement', 'testCases', 'title']);
    expect(bad.body.error.details.testCases).toContain('at least one sample');
  });

  it('gives each new attempt a random active question with its own time limit, and hides its hidden cases', async () => {
    const made = (await create(q())).body;
    await patch(QUESTION.id, { active: false }); // only the new question is active
    const res = await start();
    expect(res.body.question).toMatchObject({ id: made.id, title: 'Reverse a string', durationMinutes: 20 });
    expect(res.body.expiresAt - res.body.startedAt).toBe(20 * MIN);
    expect(res.body.question.samples).toEqual([{ input: 'abc', output: 'cba', explanation: 'simple' }]);
    expect(JSON.stringify(res.body)).not.toContain('hidden');

    const detail = (await reviewer(`/sessions/${res.body.sessionId}`)).body;
    expect(detail.question).toMatchObject({ id: made.id, title: 'Reverse a string', durationMinutes: 20 });
    expect(detail.problemTestCases).toHaveLength(2);
    expect((await reviewer('/sessions')).body.sessions[0].question.title).toBe('Reverse a string');
  });

  it('picks among all active questions', async () => {
    await create(q());
    const order = (await reviewer('/questions')).body.questions.map((x) => x.id);
    expect(order).toHaveLength(2);
    const pick = async (r, email) =>
      (await request(createApp({ db, clock, config: { reviewerKey: KEY, random: () => r } })).post('/api/sessions/start').send({ ...candidate, email })).body.question.id;
    expect(await pick(0, 'first@example.com')).toBe(order[0]);
    expect(await pick(0.99, 'last@example.com')).toBe(order[1]);
  });

  it('editing a question changes new attempts only; started attempts keep their copy', async () => {
    const made = (await create(q())).body;
    await patch(QUESTION.id, { active: false });
    const { token, sessionId } = (await start()).body;
    expect((await put(made.id, q({ title: 'Reverse a string (v2)', durationMinutes: 30 }))).status).toBe(200);

    expect((await request(app).get('/api/sessions/current').set('Authorization', `Bearer ${token}`)).body.question.title).toBe('Reverse a string');
    expect((await reviewer(`/sessions/${sessionId}`)).body.question.title).toBe('Reverse a string');
    const next = (await start({ ...candidate, email: 'next@example.com' })).body;
    expect(next.question.title).toBe('Reverse a string (v2)');
    expect(next.expiresAt - next.startedAt).toBe(30 * MIN);
  });

  it('a used question cannot be deleted, only switched off; an unused one can be deleted', async () => {
    expect((await start()).status).toBe(201); // uses the built-in question
    const inUse = await del(QUESTION.id);
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.code).toBe('question_in_use');
    expect((await reviewer('/questions')).body.questions[0].attempts).toBe(1);

    const made = (await create(q())).body;
    expect((await del(made.id)).status).toBe(204);
    expect((await reviewer(`/questions/${made.id}`)).status).toBe(404);
  });

  it('with every question switched off, no attempt can start', async () => {
    await patch(QUESTION.id, { active: false });
    const res = await start();
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('no_active_questions');
  });
});
