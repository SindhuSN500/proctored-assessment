import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import CodeView from '../components/CodeView.jsx';
import ErrorBoundary from '../components/ErrorBoundary.jsx';
import { FlagChip, scoreClass, StatusTag } from '../components/StatusTag.jsx';
import Timeline from '../components/Timeline.jsx';
import SnapshotGallery from '../components/SnapshotGallery.jsx';
import SnapshotViewer from '../components/SnapshotViewer.jsx';
import { snapshotsOf } from '../lib/snapshots.js';
import { ReviewerKeyForm, useReviewerKey } from '../components/ReviewerGate.jsx';
import { api } from '../lib/api.js';
import { languageLabel } from '../../../shared/languages.js';

const fmt = (ts) => (ts ? new Date(ts).toLocaleString() : '—');
const secs = (ms) => `${Math.round((ms ?? 0) / 1000)}s`;

export default function ReviewerSession() {
  const { id } = useParams();
  const { key, save, clear } = useReviewerKey();
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [viewing, setViewing] = useState(null); // index into the session's snapshots
  const { hash } = useLocation();
  const loaded = Boolean(s);
  // The roster's snapshot count links to #snapshots: scroll there once the page has loaded.
  useEffect(() => {
    if (loaded && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [loaded, hash]);

  useEffect(() => {
    if (!key) return;
    api
      .getSession(key, id)
      .then(({ data }) => setS(data))
      .catch((err) => {
        if (err.status === 401) clear();
        setError(err.status === 404 ? 'Session not found.' : err.message);
      });
  }, [id, key, clear]);

  if (!key) return <ReviewerKeyForm onSave={save} error={error} />;
  if (error) return <section className="card"><div className="alert error">{error}</div><Link to="/reviewer">← All attempts</Link></section>;
  if (!s) return <section className="card">Loading…</section>;

  const stats = s.stats ?? {};
  const shots = snapshotsOf(s.events);
  const problemTests = Array.isArray(s.problemTestCases) ? s.problemTestCases : [];
  return (
    <div className="audit" data-testid="session-audit">
      <Link to="/reviewer" className="small">← All attempts</Link>
      <section className="card">
        <div className="row-between">
          <div>
            <h1>{s.name}</h1>
            <div className="muted">{s.email}</div>
          </div>
          <div className="headline">
            <StatusTag status={s.status} />
            <span className={`score big ${scoreClass(s.score)}`} title="Integrity score">{s.score}</span>
          </div>
        </div>
        <dl className="facts">
          <div><dt>Started</dt><dd>{fmt(s.startedAt)}</dd></div>
          <div><dt>Deadline</dt><dd>{fmt(s.expiresAt)}</dd></div>
          <div><dt>Submitted</dt><dd>{fmt(s.submittedAt)} {s.submissionReason && <span className="muted">({s.submissionReason}, {s.submissionTiming?.replace('_', ' ')})</span>}</dd></div>
          <div>
            <dt>Question</dt>
            <dd data-testid="stat-question">
              {s.question?.title ?? '—'}
              {s.question?.durationMinutes ? <span className="muted"> · {s.question.durationMinutes} min</span> : null}
            </dd>
          </div>
          <div>
            <dt>Language</dt>
            <dd data-testid="stat-language">
              {s.language ? languageLabel(s.language) : <>{languageLabel(s.currentLanguage)} <span className="muted">(selected, not submitted)</span></>}
              {stats.languageSwitches ? <span className="muted"> · switched {stats.languageSwitches}×</span> : null}
            </dd>
          </div>
          <div>
            <dt>Camera check</dt>
            <dd data-testid="stat-camera">
              {stats.cameraTracking === 'active'
                ? `${secs(stats.faceMissingMs)} no face · ${stats.multipleFaceEvents ?? 0}× extra face · ${stats.phoneDetections ?? 0}× phone`
                : stats.cameraTracking === 'unavailable'
                  ? 'Unavailable'
                  : 'Not reported'}
            </dd>
          </div>
          <div><dt>Flagged events</dt><dd data-testid="stat-flagged">{s.flaggedEventCount ?? 0}</dd></div>
          <div><dt>Tab switches</dt><dd data-testid="stat-tab-switches">{stats.tabSwitches ?? 0}</dd></div>
          <div><dt>Time away</dt><dd>{secs(stats.awayMs)}</dd></div>
          <div><dt>Pastes</dt><dd data-testid="stat-pastes">{stats.pastes ?? 0} ({stats.largePastes ?? 0} over 100 chars)</dd></div>
          <div>
            <dt>Snapshots</dt>
            <dd data-testid="stat-snapshots">
              <a href="#snapshots">{stats.snapshots ?? 0}</a> / ~{stats.expectedSnapshots ?? 0} expected
              {stats.evidenceSnapshots ? <span className="bad-text"> · {stats.evidenceSnapshots} at a camera problem</span> : null}
            </dd>
          </div>
        </dl>
      </section>

      <section className="card" data-testid="flags">
        <h2>Summary flags</h2>
        {Array.isArray(s.flags) && s.flags.length ? (
          <ul className="flags" data-testid="flag-list">
            {s.flags.map((f) => (
              <li key={f.code}><FlagChip code={f.code} severity={f.severity} /> {f.message}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">No unusual activity detected.</p>
        )}
      </section>

      <div className="panes">
        <div>
          <section className="card">
            <div className="row-between">
              <h2>Submitted code</h2>
              {s.language && <span className="lang-badge" data-testid="code-language">{languageLabel(s.language)}</span>}
            </div>
            <ErrorBoundary><CodeView code={s.code} language={s.language} /></ErrorBoundary>
          </section>
          <section className="card" data-testid="problem-testcases">
            <h2>Problem test cases</h2>
            <p className="muted small">
              Check the submitted code against these by reading it: the app does not run code. Hidden cases are never shown to the candidate.
            </p>
            {problemTests.length ? (
              <table className="tc-table">
                <thead>
                  <tr><th>Test</th><th>Input</th><th>Expected</th><th>What it checks</th></tr>
                </thead>
                <tbody>
                  {problemTests.map((tc) => (
                    <tr key={tc.id} data-testid={`problem-test-${tc.visibility}`}>
                      <td><span className={`tag vis-${tc.visibility}`}>{tc.visibility === 'hidden' ? 'Hidden' : 'Sample'}</span></td>
                      <td><pre>{tc.input}</pre></td>
                      <td><pre>{tc.output}</pre></td>
                      <td className="small">{tc.checks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="muted">No test cases are defined for this problem.</p>
            )}
          </section>
        </div>
        <div>
          <section className="card">
            <h2>Integrity timeline</h2>
            <Timeline
              events={s.events}
              startedAt={s.startedAt}
              onOpenSnapshot={(eventId) => setViewing(Math.max(0, shots.findIndex((x) => x.id === eventId)))}
            />
          </section>
          <section className="card" id="snapshots">
            <h2>Snapshot gallery</h2>
            <SnapshotGallery shots={shots} startedAt={s.startedAt} onOpen={setViewing} />
          </section>
        </div>
      </div>
      {viewing !== null && shots[viewing] && (
        <SnapshotViewer
          shots={shots}
          index={viewing}
          startedAt={s.startedAt}
          sessionId={s.id}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}
