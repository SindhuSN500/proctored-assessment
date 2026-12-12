import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CAMERA_TRACKING, EVENT_TYPES, FACE_STATUS, PHONE_STATUS, SNAPSHOT_INTERVAL_MS, SNAPSHOT_TRIGGERS } from '../../../shared/constants.js';
import { formatClock } from '../../../shared/timing.js';
import { languageLabel, LANGUAGES } from '../../../shared/languages.js';
import CodeEditor from '../components/CodeEditor.jsx';
import ConfirmSubmit from '../components/ConfirmSubmit.jsx';
import AwayWarning from '../components/AwayWarning.jsx';
import CameraWarning from '../components/CameraWarning.jsx';
import SampleConsole from '../components/SampleConsole.jsx';
import { useCountdown } from '../hooks/useCountdown.js';
import { api } from '../lib/api.js';
import { attachFocusListeners, createFocusTracker } from '../lib/focusTracker.js';
import { pasteEventFrom } from '../lib/paste.js';
import { captureFrame, openWebcam } from '../lib/snapshot.js';
import { createCameraTracker, createEvidenceGate, evidenceTriggerFor } from '../lib/cameraTracker.js';
import { createCameraDetector } from '../lib/cameraDetector.js';
import { keys, safeStorage } from '../lib/storage.js';
import { createSubmitter, SUBMIT_STATE } from '../lib/submitter.js';
import { TelemetryQueue } from '../lib/telemetryQueue.js';
import { codeFor, loadWorkspace, resetCode, switchLanguage, withCode } from '../lib/workspace.js';

const SESSION_CACHE = 'pa.sessionCache';

/** Renders `backtick` spans as <code> without using innerHTML. */
const restoreWorkspace = (sessionId) => loadWorkspace(safeStorage.get(keys.workspace(sessionId)), safeStorage.get(keys.draft(sessionId)));

const renderInlineCode = (text) =>
  text.split(/(`[^`]+`)/g).map((part, i) => (part.startsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : part));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Tells the candidate, live, what the camera check currently sees. */
function CameraStatus({ status }) {
  const face = {
    starting: { text: 'Camera check starting…', tone: '' },
    [FACE_STATUS.PRESENT]: { text: 'Face in view', tone: 'ok' },
    [FACE_STATUS.MISSING]: { text: 'No face detected', tone: 'bad' },
    [FACE_STATUS.MULTIPLE]: { text: 'More than one face', tone: 'bad' },
    [FACE_STATUS.UNAVAILABLE]: { text: 'Camera check unavailable', tone: '' },
  }[status.face] ?? { text: '', tone: '' };
  return (
    <>
      <span className={`dot ${face.tone}`} data-testid="camera-status">{face.text}</span>
      {status.phone && <span className="dot bad" data-testid="phone-status">Phone detected</span>}
    </>
  );
}

export default function Assessment() {
  const navigate = useNavigate();
  const token = safeStorage.get(keys.token);

  const [session, setSession] = useState(null);
  const [offsetMs, setOffsetMs] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [workspace, setWorkspace] = useState(null); // { language, drafts } — see lib/workspace.js
  const [locked, setLocked] = useState(false);
  const [confirming, setConfirming] = useState(false); // submit confirmation dialog open
  const [resetArmed, setResetArmed] = useState(false); // "Reset code" asks once before acting
  const [savedAt, setSavedAt] = useState(null);
  const lockedRef = useRef(false);
  lockedRef.current = locked;
  const [submit, setSubmit] = useState({ state: SUBMIT_STATE.IDLE });
  const [online, setOnline] = useState(() => navigator.onLine);
  const [counts, setCounts] = useState({ blur: 0, paste: 0, snapshot: 0 });
  const [awayNotice, setAwayNotice] = useState(null); // { times } shown when the candidate comes back
  const [camNotice, setCamNotice] = useState(null); // { kind, faces } a second face or a phone was confirmed
  const [lastFrame, setLastFrame] = useState(null);
  const [camOn, setCamOn] = useState(false);
  // Live tracking status shown to the candidate: face = 'starting' | FACE_STATUS value; phone = visible?
  const [camStatus, setCamStatus] = useState({ face: 'starting', phone: false });

  const queueRef = useRef(null);
  const recordRef = useRef(null);
  const submitterRef = useRef(null);
  const submittingRef = useRef(false);
  const code = workspace ? codeFor(workspace) : '';
  const language = workspace?.language;
  // Refs give the auto-submit timer the latest code and language without re-subscribing.
  const codeRef = useRef(code);
  const languageRef = useRef(language);
  const videoRef = useRef(null);
  codeRef.current = code;
  languageRef.current = language;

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
    // Counters survive a reload, so the status bar and the return warning stay accurate.
    const savedCounts = safeStorage.get(keys.counts(id), null);
    const tally = { blur: 0, paste: 0, snapshot: 0, ...(savedCounts && typeof savedCounts === 'object' ? savedCounts : {}) };
    setCounts({ ...tally });
    const bump = (key) => {
      tally[key] += 1;
      safeStorage.set(keys.counts(id), tally);
      setCounts({ ...tally });
    };
    const record = (evt) => {
      const e = queue.enqueue(evt);
      if (!e) return;
      if (e.type === EVENT_TYPES.BLUR) bump('blur');
      if (e.type === EVENT_TYPES.FOCUS && !lockedRef.current) setAwayNotice({ times: tally.blur });
      if (e.type === EVENT_TYPES.PASTE) bump('paste');
      if (e.type === EVENT_TYPES.FACE) setCamStatus((c) => ({ ...c, face: e.data.status }));
      if (e.type === EVENT_TYPES.PHONE) setCamStatus((c) => ({ ...c, phone: e.data.status === PHONE_STATUS.VISIBLE }));
      if (e.type === EVENT_TYPES.SNAPSHOT) {
        bump('snapshot');
        setLastFrame(e.data.image);
      }
    };
    recordRef.current = record;

    if (safeStorage.get(keys.loadedBefore(id))) record({ type: EVENT_TYPES.RESUMED, ts: Date.now() });
    safeStorage.set(keys.loadedBefore(id), true);

    // If the candidate left the assessment page itself last time (reload, link,
    // closed tab), that departure was recorded as a blur; record the return now
    // so it pairs up, exactly like returning from another tab.
    const cameBackFromNavigation = safeStorage.get(keys.away(id)) === true;
    const tracker = createFocusTracker({
      emit: record,
      initiallyFocused: cameBackFromNavigation ? false : document.visibilityState === 'visible',
    });
    const detachFocus = attachFocusListeners(tracker);
    if (cameBackFromNavigation) {
      safeStorage.remove(keys.away(id));
      if (document.visibilityState === 'visible') tracker.regained('navigation');
    }
    // Leaving the page (reload, closing the tab, or an in-app link) does not fire
    // blur reliably, so record it here before the page goes away.
    let leftPage = false;
    const onLeavePage = () => {
      if (leftPage || lockedRef.current || submittingRef.current) return;
      leftPage = true;
      tracker.lost('navigation');
      safeStorage.set(keys.away(id), true);
      api.sendEventsOnUnload(token, queue.pendingForUnload());
    };
    window.addEventListener('pagehide', onLeavePage);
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
    let trackTimer = null;
    // Live face/phone tracking: analyses the webcam about once a second on this
    // device and records only status changes (see lib/cameraTracker.js).
    // Each confirmed camera problem also takes a snapshot of that moment
    // (evidence for the reviewer) and, for a second face or a phone, warns the candidate.
    let lastFaces; // face count from the latest confirmed status, stored on every snapshot
    const evidenceGate = createEvidenceGate();
    const camera = createCameraTracker({
      emit: (evt) => {
        record(evt);
        if (evt.type === EVENT_TYPES.FACE && Number.isInteger(evt.data?.count)) lastFaces = evt.data.count;
        const trigger = evidenceTriggerFor(evt);
        if (!trigger || lockedRef.current) return;
        if (evidenceGate(trigger)) {
          snap(trigger);
          queue.flush();
        }
        if (trigger !== SNAPSHOT_TRIGGERS.NO_FACE) setCamNotice({ kind: trigger, faces: evt.data?.count });
      },
    });
    openWebcam().then(async (s) => {
      if (disposed) return s?.getTracks().forEach((t) => t.stop());
      if (!s || !videoRef.current) {
        camera.markUnavailable('no_camera');
        return undefined;
      }
      stream = s;
      videoRef.current.srcObject = s;
      setCamOn(true);

      let detector;
      try {
        detector = await createCameraDetector();
      } catch {
        if (!disposed) camera.markUnavailable('detector_failed');
        return undefined;
      }
      const analyse = async () => {
        if (disposed || lockedRef.current) return; // stops once submitted or expired
        const video = videoRef.current;
        if (video && video.readyState >= 2) {
          try {
            camera.update(await detector.analyze(video));
          } catch {
            /* skip a frame that could not be analysed */
          }
        }
        if (!disposed) trackTimer = setTimeout(analyse, CAMERA_TRACKING.CHECK_INTERVAL_MS);
      };
      analyse();
      return undefined;
    });
    const snap = (trigger) =>
      record(captureFrame({ video: videoRef.current, label: session.name, frameNo: ++frameNo, sessionId: id, trigger, faces: lastFaces }));
    const firstSnap = setTimeout(() => snap(), 1500);
    const snapTimer = setInterval(() => snap(), SNAPSHOT_INTERVAL_MS);
    // Browsers throttle timers in background tabs, so periodic snapshots and
    // uploads nearly stop while the candidate is away. Send what is queued the
    // moment the tab is hidden, and take a fresh snapshot as soon as they return.
    let lastReturnSnap = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        queue.flush();
      } else if (Date.now() - lastReturnSnap > 5000) {
        lastReturnSnap = Date.now();
        snap(SNAPSHOT_TRIGGERS.RETURNED);
        queue.flush();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      detachFocus();
      window.removeEventListener('blur', flushNow);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      clearInterval(flushTimer);
      clearTimeout(firstSnap);
      clearInterval(snapTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onLeavePage);
      onLeavePage(); // unmounting while the test is still open = leaving via an in-app link
      clearTimeout(trackTimer);
      submitter.dispose();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [session, token, navigate]);

  // Autosave every language's draft locally so a refresh never loses work.
  useEffect(() => {
    if (session && workspace && !locked) {
      safeStorage.set(keys.workspace(session.sessionId), workspace);
      setSavedAt(Date.now());
    }
  }, [workspace, session, locked]);

  // "Reset code" needs a second click within 4s, so one stray click can't wipe a draft.
  useEffect(() => {
    if (!resetArmed) return undefined;
    const t = setTimeout(() => setResetArmed(false), 4000);
    return () => clearTimeout(t);
  }, [resetArmed]);
  const onReset = () => {
    if (locked) return;
    if (!resetArmed) {
      setResetArmed(true);
      return;
    }
    setResetArmed(false);
    setWorkspace((ws) => resetCode(ws));
  };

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
    setConfirming(false);
    setLocked(true);
    setAwayNotice(null);
    // Get queued telemetry to the server before the session closes, but never
    // block on it: whatever is still queued is sent inside the submission itself.
    await Promise.race([queueRef.current?.drain(), sleep(3000)]);
    // Unsent events ride along with the submission; snapshots last, and within the request size limit.
    const pending = queueRef.current?.pending ?? [];
    const ordered = [...pending.filter((e) => e.type !== EVENT_TYPES.SNAPSHOT), ...pending.filter((e) => e.type === EVENT_TYPES.SNAPSHOT)];
    const unsent = [];
    let bytes = 0;
    for (const e of ordered.slice(0, 200)) {
      const size = JSON.stringify(e).length;
      if (bytes + size > 1_500_000) break;
      unsent.push(e);
      bytes += size;
    }
    submitterRef.current.submit({ code: codeRef.current, language: languageRef.current, reason, events: unsent });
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
          <CameraStatus status={camStatus} />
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

      <div className="panes hr-panes">
        <article className="card question" data-testid="problem-panel">
          <div className="question-head">
            <h2>{q.title}</h2>
            <span className="muted small">
              Single question · {session ? Math.round((session.expiresAt - session.startedAt) / 60_000) : q.durationMinutes ?? 15} minutes · any of {LANGUAGES.length} languages
            </span>
          </div>
          <p className="prompt">{renderInlineCode(q.statement ?? q.prompt ?? '')}</p>
          <h3>Input format</h3>
          <ul className="spec">{(q.inputFormat ?? []).map((line, i) => <li key={i}>{renderInlineCode(line)}</li>)}</ul>
          <h3>Output format</h3>
          <p className="prompt">{renderInlineCode(q.outputFormat ?? '')}</p>
          {(q.constraints ?? []).length > 0 && (
            <>
              <h3>Constraints</h3>
              <ul className="spec">{q.constraints.map((line, i) => <li key={i}>{line}</li>)}</ul>
            </>
          )}
          {(q.samples ?? []).map((sample, i) => (
            <div className="sample" key={i}>
              <h3>Sample {i}</h3>
              <div className="sample-io">
                <div><span className="muted small">Input</span><pre>{sample.input}</pre></div>
                <div><span className="muted small">Output</span><pre>{sample.output}</pre></div>
              </div>
              {sample.explanation && <p className="muted small">{sample.explanation}</p>}
            </div>
          ))}
          <p className="muted small">The problem is the same in every language: read from standard input, write to standard output.</p>
        </article>
        <div className="card editor-pane">
          <div className="editor-toolbar">
            <label htmlFor="language-select">Language</label>
            <select id="language-select" data-testid="language-select" value={language} onChange={onLanguageChange} disabled={locked}>
              {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
            <span className="toolbar-spacer" />
            <span className="muted small" data-testid="save-status">
              {locked ? 'Editor locked' : savedAt ? 'Draft saved on this device' : ''}
            </span>
            <button type="button" className={resetArmed ? 'danger' : ''} onClick={onReset} disabled={locked} data-testid="reset-code">
              {resetArmed ? 'Click again to reset' : 'Reset code'}
            </button>
          </div>
          <CodeEditor value={code} onChange={onCodeChange} onPaste={onPaste} disabled={locked} language={language} />
          <SampleConsole samples={q.samples ?? []} />
          <div className="actions">
            <span className="muted small">{locked ? 'Your answer has been submitted or time is up.' : 'You can submit once. This cannot be undone.'}</span>
            <button className="primary" type="button" onClick={() => setConfirming(true)} disabled={locked} data-testid="submit">
              {submit.state === SUBMIT_STATE.SENDING ? 'Submitting…' : 'Submit solution'}
            </button>
          </div>
        </div>
      </div>
      {camNotice && !awayNotice && !locked && !confirming && (
        <CameraWarning kind={camNotice.kind} faces={camNotice.faces} onClose={() => setCamNotice(null)} />
      )}
      {awayNotice && !locked && !confirming && (
        <AwayWarning times={awayNotice.times} onClose={() => setAwayNotice(null)} />
      )}
      {confirming && !locked && (
        <ConfirmSubmit
          languageLabel={languageLabel(language)}
          onCancel={() => setConfirming(false)}
          onConfirm={() => doSubmit('manual')}
        />
      )}
    </div>
  );
}
