import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import CodeView from '../components/CodeView.jsx';
import ErrorBoundary from '../components/ErrorBoundary.jsx';
import { FlagChip, scoreClass, StatusTag } from '../components/StatusTag.jsx';
import Timeline from '../components/Timeline.jsx';
import { ReviewerKeyForm, useReviewerKey } from '../components/ReviewerGate.jsx';
import { api } from '../lib/api.js';

const fmt = (ts) => (ts ? new Date(ts).toLocaleString() : '—');
const secs = (ms) => `${Math.round((ms ?? 0) / 1000)}s`;

export default function ReviewerSession() {
  const { id } = useParams();
  const { key, save, clear } = useReviewerKey();
  const [s, setS] = useState(null);
  const [error, setError] = useState('');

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
          <div><dt>Tab switches</dt><dd data-testid="stat-tab-switches">{stats.tabSwitches ?? 0}</dd></div>
          <div><dt>Time away</dt><dd>{secs(stats.awayMs)}</dd></div>
          <div><dt>Pastes</dt><dd>{stats.pastes ?? 0} ({stats.largePastes ?? 0} large)</dd></div>
          <div><dt>Snapshots</dt><dd>{stats.snapshots ?? 0} / ~{stats.expectedSnapshots ?? 0} expected</dd></div>
        </dl>
      </section>

      <section className="card" data-testid="flags">
        <h2>Summary flags</h2>
        {Array.isArray(s.flags) && s.flags.length ? (
          <ul className="flags">
            {s.flags.map((f) => (
              <li key={f.code}><FlagChip code={f.code} severity={f.severity} /> {f.message}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">No unusual activity detected.</p>
        )}
      </section>

      <div className="panes">
        <section className="card">
          <h2>Submitted code</h2>
          <ErrorBoundary><CodeView code={s.code} language={s.question?.language} /></ErrorBoundary>
        </section>
        <section className="card">
          <h2>Integrity timeline</h2>
          <Timeline events={s.events} startedAt={s.startedAt} />
        </section>
      </div>
    </div>
  );
}
