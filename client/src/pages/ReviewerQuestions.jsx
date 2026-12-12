import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ReviewerNav from '../components/ReviewerNav.jsx';
import { ReviewerKeyForm, useReviewerKey } from '../components/ReviewerGate.jsx';
import { api } from '../lib/api.js';

/** The question bank: each new attempt gets one active question at random. */
export default function ReviewerQuestions() {
  const { key, save, clear } = useReviewerKey();
  const [questions, setQuestions] = useState(null);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(null);

  const load = useCallback(async () => {
    if (!key) return;
    try {
      const { data } = await api.listQuestions(key);
      setQuestions(data.questions);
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
  }, [load]);

  if (!key) return <ReviewerKeyForm onSave={save} error={error} />;

  async function toggle(q) {
    // Flip at once; put it back if the server refuses.
    const flip = (active) => setQuestions((list) => list.map((x) => (x.id === q.id ? { ...x, active } : x)));
    flip(!q.active);
    try {
      await api.setQuestionActive(key, q.id, !q.active);
    } catch (err) {
      flip(q.active);
      setError(err.message);
    }
  }

  async function remove(q) {
    setConfirmDelete(null);
    try {
      await api.deleteQuestion(key, q.id);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  const activeCount = (questions ?? []).filter((q) => q.active).length;

  return (
    <section className="card">
      <ReviewerNav />
      <div className="row-between">
        <h1>Questions</h1>
        <Link className="button primary" to="/reviewer/questions/new" data-testid="add-question">+ Add question</Link>
      </div>
      <p className="muted">
        Each new attempt gets <strong>one active question at random</strong>, with that question's time limit.
        Editing a question changes new attempts only; attempts already started keep the version they were given.
      </p>
      {error && <div className="alert error" role="alert">{error}</div>}
      {questions && activeCount === 0 && (
        <div className="alert warn" role="alert" data-testid="no-active">No question is switched on, so candidates cannot start. Switch one on.</div>
      )}
      {questions == null ? (
        <p className="muted">Loading…</p>
      ) : (
        <table className="roster" data-testid="question-list">
          <thead>
            <tr>
              <th>Question</th>
              <th>Time limit</th>
              <th>Test cases</th>
              <th>Attempts</th>
              <th>In use</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {questions.map((q) => {
              const samples = q.testCases.filter((t) => t.visibility === 'sample').length;
              return (
                <tr key={q.id} data-testid="question-row">
                  <td>
                    <Link to={`/reviewer/questions/${q.id}`}>{q.title}</Link>
                    <div className="muted small">{q.id}</div>
                  </td>
                  <td>{q.durationMinutes} min</td>
                  <td className="small">{samples} sample, {q.testCases.length - samples} hidden</td>
                  <td>{q.attempts}</td>
                  <td>
                    <label className="switch">
                      <input type="checkbox" checked={q.active} onChange={() => toggle(q)} data-testid="question-active" aria-label={`Give "${q.title}" to new candidates`} />
                      <span>{q.active ? 'On' : 'Off'}</span>
                    </label>
                  </td>
                  <td>
                    <div className="question-actions">
                    <Link to={`/reviewer/questions/${q.id}`}>Edit</Link>
                    {q.attempts === 0 &&
                      (confirmDelete === q.id ? (
                        <>
                          <button type="button" className="danger" onClick={() => remove(q)} data-testid="confirm-delete">Delete</button>
                          <button type="button" onClick={() => setConfirmDelete(null)}>Keep</button>
                        </>
                      ) : (
                        <button type="button" onClick={() => setConfirmDelete(q.id)} data-testid="delete-question">Delete</button>
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="muted small">A question that has been given to a candidate cannot be deleted (their attempt refers to it); switch it off instead.</p>
    </section>
  );
}
