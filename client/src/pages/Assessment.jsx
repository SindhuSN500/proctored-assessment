import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EVENT_TYPES, SNAPSHOT_INTERVAL_MS } from '../../../shared/constants.js';
import { formatClock } from '../../../shared/timing.js';
import { LANGUAGES } from '../../../shared/languages.js';
import CodeEditor from '../components/CodeEditor.jsx';
import TestCasesPanel from '../components/TestCasesPanel.jsx';
import { useCountdown } from '../hooks/useCountdown.js';
import { api } from '../lib/api.js';
import { attachFocusListeners, createFocusTracker } from '../lib/focusTracker.js';
import { pasteEventFrom } from '../lib/paste.js';
import { captureFrame, openWebcam } from '../lib/snapshot.js';
import { keys, safeStorage } from '../lib/storage.js';
import { createSubmitter, SUBMIT_STATE } from '../lib/submitter.js';
import { TelemetryQueue } from '../lib/telemetryQueue.js';
import { addTestCase, codeFor, loadWorkspace, removeTestCase, switchLanguage, updateTestCase, withCode } from '../lib/workspace.js';

const SESSION_CACHE = 'pa.sessionCache';

/** Renders `backtick` spans as <code> without using innerHTML. */
const restoreWorkspace = (sessionId) => loadWorkspace(safeStorage.get(keys.workspace(sessionId)), safeStorage.get(keys.draft(sessionId)));

const renderInlineCode = (text) =>
  text.split(/(`[^`]+`)/g).map((part, i) => (part.startsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : part));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default function Assessment() {
  const navigate = useNavigate();
  const token = safeStorage.get(keys.token);

  const [session, setSession] = useState(null);
  const [offsetMs, setOffsetMs] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [workspace, setWorkspace] = useState(null); // { language, drafts } — see lib/workspace.js
  const [locked, setLocked] = useState(false);
  const [submit, setSubmit] = useState({ state: SUBMIT_STATE.IDLE });
  const [online, setOnline] = useState(() => navigator.onLine);
  const [counts, setCounts] = useState({ blur: 0, paste: 0, snapshot: 0 });
  const [lastFrame, setLastFrame] = useState(null);
  const [camOn, setCamOn] = useState(false);

  const queueRef = useRef(null);
  const recordRef = useRef(null);
  const submitterRef = useRef(null);
  const submittingRef = useRef(false);
  const code = workspace ? codeFor(workspace) : '';
  const language = workspace?.language;
  // Refs give the auto-submit timer the latest code and language without re-subscribing.
  const codeRef = useRef(code);
  const languageRef = useRef(language);
  const testCasesRef = useRef(workspace?.testCases ?? []);
  const videoRef = useRef(null);
  codeRef.current = code;
  languageRef.current = language;
  testCasesRef.current = workspace?.testCases ?? [];

  // 1. Load the session from the server (authoritative deadline), with an offline fallback.
  useEffect(() => {
    if (!token) {
      navigate('/', { replace: true });
      return;
    }
    const t0 = Date.now();
    api
      .current(token)
      .then(({ data }) => {
        const offset = Math.round(data.serverNow - (t0 + Date.now()) / 2);
        safeStorage.set(SESSION_CACHE, { ...data, offsetMs: offset });
        if (data.status === 'submitted' && !safeStorage.get(keys.pendingSubmission(data.sessionId))) {
          navigate('/done', { replace: true });
          return;
        }
        setOffsetMs(offset);
        setWorkspace(restoreWorkspace(data.sessionId));
        setSession(data);
      })
      .catch((err) => {
        if (err.status === 401) {
          safeStorage.remove(keys.token);
          navigate('/', { replace: true });
          return;
        }
        const cached = safeStorage.get(SESSION_CACHE);
        if (err.status === 0 && cached) {
          setOffsetMs(cached.offsetMs ?? 0);
          setWorkspace(restoreWorkspace(cached.sessionId));
          setSession(cached);
          return;
        }
        setLoadError(err.status === 0 ? 'You are offline and no session is cached on this device.' : err.message);
      });
  }, [navigate, token]);

  // 2. Wire telemetry, submission and snapshots once the session is known.
  useEffect(() => {
    if (!session) return undefined;
    const id = session.sessionId;

    const queue = new TelemetryQueue({ send: (batch) => api.sendEvents(token, batch), store: safeStorage, storageKey: keys.queue(id) });
    queueRef.current = queue;
    const record = (evt) => {
      const e = queue.enqueue(evt);
      if (!e) return;
      if (e.type === EVENT_TYPES.BLUR) setCounts((c) => ({ ...c, blur: c.blur + 1 }));
      if (e.type === EVENT_TYPES.PASTE) setCounts((c) => ({ ...c, paste: c.paste + 1 }));
      if (e.type === EVENT_TYPES.SNAPSHOT) {
        setCounts((c) => ({ ...c, snapshot: c.snapshot + 1 }));
        setLastFrame(e.data.image);
      }
    };
    recordRef.current = record;

    if (safeStorage.get(keys.loadedBefore(id))) record({ type: EVENT_TYPES.RESUMED, ts: Date.now() });
    safeStorage.set(keys.loadedBefore(id), true);

    const tracker = createFocusTracker({ emit: record, initiallyFocused: document.visibilityState === 'visible' });
    const detachFocus = attachFocusListeners(tracker);
    const flushNow = () => queue.flush();
    window.addEventListener('blur', flushNow);
    const flushTimer = setInterval(flushNow, 4000);

    const submitter = createSubmitter({
      submitFn: (payload) => api.submit(token, payload),
      store: safeStorage,
      storageKey: keys.pendingSubmission(id),
      onChange: (s) => {
        setSubmit(s);
        if (s.state === SUBMIT_STATE.DONE) {
          queue.close();
          safeStorage.remove(keys.draft(id));
          safeStorage.remove(keys.workspace(id));
          navigate('/done', { replace: true, state: s.result });
        }
      },
    });
    submitterRef.current = submitter;
    if (submitter.hasPending()) {
      // A submission was cached before a refresh/crash: resume sending it.
      setLocked(true);
      submittingRef.current = true;
      submitter.submit({});
    }

    const onOnline = () => {
      setOnline(true);
      queue.flush();
      submitter.retryNow();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    let frameNo = 0;
    let stream = null;
    let disposed = false;
    openWebcam().then((s) => {
      if (disposed) return s?.getTracks().forEach((t) => t.stop());
      if (s && videoRef.current) {
        stream = s;
        videoRef.current.srcObject = s;
        setCamOn(true);
      }
      return undefined;
    });
    const snap = () => record(captureFrame({ video: videoRef.current, label: session.name, frameNo: ++frameNo }));
    const firstSnap = setTimeout(snap, 1500);
    const snapTimer = setInterval(snap, SNAPSHOT_INTERVAL_MS);

    return () => {
      disposed = true;
      detachFocus();
      window.removeEventListener('blur', flushNow);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      clearInterval(flushTimer);
      clearTimeout(firstSnap);
      clearInterval(snapTimer);
      submitter.dispose();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [session, token, navigate]);

  // Autosave every language's draft locally so a refresh never loses work.
  useEffect(() => {
    if (session && workspace && !locked) safeStorage.set(keys.workspace(session.sessionId), workspace);
  }, [workspace, session, locked]);

  const onCodeChange = (next) => setWorkspace((ws) => withCode(ws, next));

  // Switching language only swaps which draft is shown: the session, the server
  // deadline and the countdown are untouched. The switch is logged for reviewers.
  const onLanguageChange = (e) => {
    const next = e.target.value;
    if (locked || !workspace || next === workspace.language) return;
    recordRef.current?.({ type: EVENT_TYPES.LANGUAGE, ts: Date.now(), data: { from: workspace.language, to: next } });
    setWorkspace((ws) => switchLanguage(ws, next));
  };

  const doSubmit = useCallback(async (reason) => {
    if (submittingRef.current || !submitterRef.current) return; // UC-05 client-side guard
    submittingRef.current = true;
    setLocked(true);
    // Get queued telemetry to the server before the session closes, but never block on it.
    await Promise.race([queueRef.current?.drain(), sleep(3000)]);
    submitterRef.current.submit({ code: codeRef.current, language: languageRef.current, testCases: testCasesRef.current, reason });
  }, []);

  const remaining = useCountdown({
    expiresAt: session?.expiresAt,
    offsetMs,
    onExpire: () => doSubmit('auto'), // UC-04: lock immediately, then push the payload
  });

  const onPaste = (e) => recordRef.current?.(pasteEventFrom(e));

  if (loadError) return <section className="card narrow"><div className="alert error">{loadError}</div></section>;
  if (!session || !workspace) return <section className="card narrow">Loading your assessment…</section>;

  const q = session.question;
  const timeUp = remaining === 0;
  const lowTime = remaining != null && remaining < 2 * 60 * 1000;

  return (
    <div className="workspace">
      <div className="statusbar">
        <div className={`clock ${lowTime ? 'low' : ''}`} data-testid="timer" aria-live="polite">
          {formatClock(remaining ?? 0)}
        </div>
        <div className="counters" data-testid="counters">
          <span>Tab switches: <b>{counts.blur}</b></span>
          <span>Pastes: <b>{counts.paste}</b></span>
          <span>Snapshots: <b>{counts.snapshot}</b></span>
          <span className={`dot ${online ? 'ok' : 'bad'}`}>{online ? 'Online' : 'Offline'}</span>
        </div>
        <div className="cam" title={camOn ? 'Webcam on' : 'Synthetic frames (no webcam)'}>
          <video ref={videoRef} autoPlay muted playsInline style={{ display: camOn ? 'block' : 'none' }} />
          {!camOn && (lastFrame ? <img src={lastFrame} alt="Latest snapshot" /> : <div className="cam-empty">camera</div>)}
        </div>
      </div>

      {submit.state === SUBMIT_STATE.RETRYING && (
        <div className="alert warn" role="alert" data-testid="retry-alert">
          Could not reach the server. Your answer is saved on this device and will be sent automatically
          (attempt {submit.attempt}, next try in {Math.round((submit.nextRetryMs ?? 0) / 1000)}s).{' '}
          <button type="button" onClick={() => submitterRef.current?.retryNow()}>Retry now</button>
        </div>
      )}
      {submit.state === SUBMIT_STATE.FAILED && (
        <div className="alert error" role="alert">Submission was rejected: {submit.error?.message}</div>
      )}
      {timeUp && submit.state !== SUBMIT_STATE.RETRYING && (
        <div className="alert info" role="status">Time is up. Your answer is being submitted automatically.</div>
      )}

      <div className="panes">
        <article className="card question">
          <h2>{q.title}</h2>
          <p className="prompt">{renderInlineCode(q.statement ?? q.prompt ?? '')}</p>
          <h3>Input format</h3>
          <ul className="spec">{(q.inputFormat ?? []).map((line) => <li key={line}>{renderInlineCode(line)}</li>)}</ul>
          <h3>Output format</h3>
          <p className="prompt">{renderInlineCode(q.outputFormat ?? '')}</p>
          <h3>Constraints</h3>
          <ul className="spec">{(q.constraints ?? []).map((line) => <li key={line}>{line}</li>)}</ul>
          {(q.samples ?? []).map((sample, i) => (
            <div className="sample" key={sample.input}>
              <h3>Sample {i + 1}</h3>
              <div className="sample-io">
                <div><span className="muted small">Input</span><pre>{sample.input}</pre></div>
                <div><span className="muted small">Output</span><pre>{sample.output}</pre></div>
              </div>
              {sample.explanation && <p className="muted small">{sample.explanation}</p>}
            </div>
          ))}
          <p className="muted small">The problem is the same in every language: read from standard input, write to standard output. Your draft is saved on this device as you type, separately for each language.</p>
        </article>
        <div className="card editor-pane">
          <div className="editor-toolbar">
            <label htmlFor="language-select">Language</label>
            <select id="language-select" data-testid="language-select" value={language} onChange={onLanguageChange} disabled={locked}>
              {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          </div>
          <CodeEditor value={code} onChange={onCodeChange} onPaste={onPaste} disabled={locked} language={language} />
          <TestCasesPanel
            testCases={workspace.testCases}
            disabled={locked}
            onAdd={() => setWorkspace((ws) => addTestCase(ws))}
            onChange={(i, field, value) => setWorkspace((ws) => updateTestCase(ws, i, field, value))}
            onRemove={(i) => setWorkspace((ws) => removeTestCase(ws, i))}
          />
          <div className="actions">
            <span className="muted small">{locked ? 'Editor locked.' : 'You can submit once. This cannot be undone.'}</span>
            <button className="primary" type="button" onClick={() => doSubmit('manual')} disabled={locked} data-testid="submit">
              {submit.state === SUBMIT_STATE.SENDING ? 'Submitting…' : 'Submit solution'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
