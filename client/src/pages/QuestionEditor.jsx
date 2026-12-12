import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import ReviewerNav from '../components/ReviewerNav.jsx';
import { ReviewerKeyForm, useReviewerKey } from '../components/ReviewerGate.jsx';
import { api } from '../lib/api.js';
import { DEFAULT_DURATION_MINUTES, QUESTION_LIMITS, validateQuestion } from '../../../shared/questions.js';

const emptyCase = (visibility) => ({ visibility, input: '', output: '', checks: '' });
const EMPTY = {
  title: '',
  statement: '',
  inputFormat: '',
  outputFormat: '',
  constraints: '',
  durationMinutes: DEFAULT_DURATION_MINUTES,
  active: true,
  testCases: [emptyCase('sample'), emptyCase('hidden')],
};

/** Form for a new question (/reviewer/questions/new) or an existing one (/reviewer/questions/:id). */
export default function QuestionEditor() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const { key, save, clear } = useReviewerKey();
  const [form, setForm] = useState(isNew ? EMPTY : null);
  const [attempts, setAttempts] = useState(0);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isNew || !key) return;
    api
      .getQuestion(key, id)
      .then(({ data }) => {
        setAttempts(data.attempts);
        setForm({
          ...data,
          inputFormat: data.inputFormat.join('\n'),
          constraints: data.constraints.join('\n'),
          testCases: data.testCases.map(({ visibility, input, output, checks }) => ({ visibility, input, output, checks: checks ?? '' })),
        });
      })
      .catch((err) => {
        if (err.status === 401) clear();
        setMessage(err.status === 404 ? 'Question not found.' : err.message);
      });
  }, [id, isNew, key, clear]);

  if (!key) return <ReviewerKeyForm onSave={save} />;
  if (!form) return <section className="card"><ReviewerNav />{message ? <div className="alert error">{message}</div> : <p className="muted">Loading…</p>}</section>;

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const setCase = (i, field) => (e) =>
    setForm((f) => ({ ...f, testCases: f.testCases.map((c, j) => (j === i ? { ...c, [field]: e.target.value } : c)) }));
  const addCase = (visibility) => setForm((f) => ({ ...f, testCases: [...f.testCases, emptyCase(visibility)] }));
  const removeCase = (i) => setForm((f) => ({ ...f, testCases: f.testCases.filter((_, j) => j !== i) }));
  const moveCase = (i, d) =>
    setForm((f) => {
      const list = [...f.testCases];
      [list[i], list[i + d]] = [list[i + d], list[i]];
      return { ...f, testCases: list };
    });

  async function onSubmit(e) {
    e.preventDefault();
    setMessage('');
    const body = { ...form, durationMinutes: Number(form.durationMinutes) };
    // Same rules as the server, so mistakes show at once; the server checks again.
    const local = validateQuestion(body);
    setErrors(local.errors ?? {});
    if (local.errors) {
      setMessage('Please fix the highlighted fields.');
      return;
    }
    setBusy(true);
    try {
      if (isNew) await api.createQuestion(key, body);
      else await api.updateQuestion(key, id, body);
      navigate('/reviewer/questions');
    } catch (err) {
      if (err.status === 401) clear();
      if (err.details && typeof err.details === 'object') setErrors(err.details);
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  const err = (field) => errors[field] && <span className="field-error" role="alert">{errors[field]}</span>;

  return (
    <section className="card question-editor">
      <ReviewerNav />
      <p><Link to="/reviewer/questions">← All questions</Link></p>
      <h1>{isNew ? 'Add a question' : 'Edit question'}</h1>
      {!isNew && attempts > 0 && (
        <div className="alert info">{attempts} attempt(s) already used this question. They keep the version they were given; your changes apply to new attempts.</div>
      )}
      <form onSubmit={onSubmit} noValidate data-testid="question-form">
        <label>
          Title
          <input name="title" value={form.title} onChange={set('title')} maxLength={QUESTION_LIMITS.TITLE_MAX} aria-invalid={!!errors.title} />
          {err('title')}
        </label>
        <label>
          Problem statement
          <span className="muted small">Wrap names in `backticks` to show them as code.</span>
          <textarea name="statement" rows={6} value={form.statement} onChange={set('statement')} aria-invalid={!!errors.statement} />
          {err('statement')}
        </label>
        <div className="two-col">
          <label>
            Input format <span className="muted small">(one line per row)</span>
            <textarea name="inputFormat" rows={4} value={form.inputFormat} onChange={set('inputFormat')} aria-invalid={!!errors.inputFormat} />
            {err('inputFormat')}
          </label>
          <label>
            Output format
            <textarea name="outputFormat" rows={4} value={form.outputFormat} onChange={set('outputFormat')} aria-invalid={!!errors.outputFormat} />
            {err('outputFormat')}
          </label>
        </div>
        <div className="two-col">
          <label>
            Constraints <span className="muted small">(one per row, optional)</span>
            <textarea name="constraints" rows={4} value={form.constraints} onChange={set('constraints')} aria-invalid={!!errors.constraints} />
            {err('constraints')}
          </label>
          <div>
            <label>
              Time limit (minutes)
              <input
                name="durationMinutes"
                type="number"
                min={QUESTION_LIMITS.MIN_MINUTES}
                max={QUESTION_LIMITS.MAX_MINUTES}
                value={form.durationMinutes}
                onChange={set('durationMinutes')}
                aria-invalid={!!errors.durationMinutes}
              />
              {err('durationMinutes')}
            </label>
            <label className="check">
              <input type="checkbox" name="active" checked={form.active} onChange={set('active')} />
              Give this question to new candidates
            </label>
          </div>
        </div>

        <fieldset className="cases">
          <legend>Test cases</legend>
          <p className="muted small">
            <strong>Sample</strong> cases are shown to candidates in the problem. <strong>Hidden</strong> cases are shown only to reviewers, to check submitted code
            against (the app does not run code). At least one sample is required.
          </p>
          {err('testCases')}
          {form.testCases.map((c, i) => (
            <div className={`case-row ${c.visibility}`} key={i} data-testid="case-row">
              <div className="case-head">
                <strong>Test case {i + 1}</strong>
                <select value={c.visibility} onChange={setCase(i, 'visibility')} aria-label={`Test case ${i + 1} visibility`} data-testid="case-visibility">
                  <option value="sample">Sample (candidates see it)</option>
                  <option value="hidden">Hidden (reviewers only)</option>
                </select>
                <span className="spacer" />
                <button type="button" onClick={() => moveCase(i, -1)} disabled={i === 0} aria-label={`Move test case ${i + 1} up`}>↑</button>
                <button type="button" onClick={() => moveCase(i, 1)} disabled={i === form.testCases.length - 1} aria-label={`Move test case ${i + 1} down`}>↓</button>
                <button type="button" onClick={() => removeCase(i)} aria-label={`Remove test case ${i + 1}`} data-testid="case-remove">Remove</button>
              </div>
              <div className="two-col">
                <label>
                  Input (stdin)
                  <textarea rows={3} className="mono" value={c.input} onChange={setCase(i, 'input')} data-testid="case-input" />
                </label>
                <label>
                  Expected output
                  <textarea rows={3} className="mono" value={c.output} onChange={setCase(i, 'output')} data-testid="case-output" />
                </label>
              </div>
              <label>
                Note <span className="muted small">(optional: what this case checks; shown under samples)</span>
                <input value={c.checks} onChange={setCase(i, 'checks')} data-testid="case-checks" />
              </label>
            </div>
          ))}
          <div className="case-add">
            <button type="button" onClick={() => addCase('sample')} data-testid="add-sample">+ Sample case</button>
            <button type="button" onClick={() => addCase('hidden')} data-testid="add-hidden">+ Hidden case</button>
          </div>
        </fieldset>

        {message && <div className="alert error" role="alert">{message}</div>}
        <div className="form-actions">
          <Link to="/reviewer/questions">Cancel</Link>
          <button className="primary" type="submit" disabled={busy} data-testid="save-question">
            {busy ? 'Saving…' : isNew ? 'Add question' : 'Save changes'}
          </button>
        </div>
      </form>
    </section>
  );
}
