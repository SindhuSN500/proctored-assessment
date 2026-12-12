import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FlagChip, scoreClass, StatusTag } from '../components/StatusTag.jsx';
import { ReviewerKeyForm, useReviewerKey } from '../components/ReviewerGate.jsx';
import ReviewerNav from '../components/ReviewerNav.jsx';
import { api } from '../lib/api.js';
import { languageLabel } from '../../../shared/languages.js';

const FILTERS = ['all', 'in_progress', 'submitted', 'expired'];

export default function ReviewerList() {
  const { key, save, clear } = useReviewerKey();
  const [sessions, setSessions] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');

  const load = useCallback(async () => {
    if (!key) return;
    try {
      const { data } = await api.listSessions(key);
      setSessions(data.sessions);
      setError('');
    } catch (err) {
      if (err.status === 401) {
        clear();
        setError('That reviewer key was not accepted.');
      } else setError(err.message);
    }
  }, [key, clear]);

  useEffect(() => {
    load();
    const id = setInterval(load, 10_000); // in-progress sessions change while you watch
    return () => clearInterval(id);
  }, [load]);

  if (!key) return <ReviewerKeyForm onSave={save} error={error} />;

  const shown = (sessions ?? []).filter((s) => filter === 'all' || s.status === filter);

  return (
    <section className="card">
      <ReviewerNav />
      <div className="row-between">
        <h1>Candidate attempts</h1>
        <div className="filters">
          {FILTERS.map((f) => (
            <button key={f} type="button" className={filter === f ? 'pill active' : 'pill'} onClick={() => setFilter(f)}>
              {f === 'all' ? 'All' : f.replace('_', '-')}
            </button>
          ))}
          <button type="button" className="pill" onClick={load}>Refresh</button>
        </div>
      </div>
      {error && <div className="alert error">{error}</div>}
      {sessions == null ? (
        <p className="muted">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="muted" data-testid="empty-roster">No attempts yet.</p>
      ) : (
        <table className="roster" data-testid="roster">
          <thead>
            <tr>
              <th>Candidate</th>
              <th>Status</th>
              <th>Question</th>
              <th>Language</th>
              <th>Started</th>
              <th title="Integrity score, 100 = no concerns">Score</th>
              <th title="Times the candidate left the test">Tab switches</th>
              <th>Pastes</th>
              <th title="Snapshots received (one every 30 s)">Snapshots</th>
              <th title="Tab switches + large pastes + unreadable events">Flagged events</th>
              <th>Flags</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((s) => (
              <tr key={s.id}>
                <td>
                  <Link to={`/reviewer/sessions/${s.id}`}>{s.name}</Link>
                  <div className="muted small">{s.email}</div>
                </td>
                <td><StatusTag status={s.status} /></td>
                <td className="small" data-testid="roster-question">{s.question?.title ?? '—'}</td>
                <td data-testid="roster-language">
                  {s.language ? languageLabel(s.language) : <span className="muted">{languageLabel(s.currentLanguage)} (selected)</span>}
                </td>
                <td className="small">{new Date(s.startedAt).toLocaleString()}</td>
                <td><span className={`score ${scoreClass(s.score)}`}>{s.score}</span></td>
                <td data-testid="roster-switches">{s.tabSwitches ?? 0}</td>
                <td data-testid="roster-pastes">{s.pastes ?? 0}</td>
                <td data-testid="roster-snapshots">
                  <Link to={`/reviewer/sessions/${s.id}#snapshots`} aria-label={`${s.snapshots ?? 0} snapshots of ${s.name}, open gallery`}>{s.snapshots ?? 0}</Link>
                </td>
                <td className={s.flaggedEventCount ? 'strong' : 'muted'}>{s.flaggedEventCount}</td>
                <td>{s.flags.length ? s.flags.map((f) => <FlagChip key={f.code} code={f.code} severity={f.severity} />) : <span className="muted small">none</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
