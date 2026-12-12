import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { keys, safeStorage } from '../lib/storage.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateOnboarding({ name, email, webcam, screen }) {
  const errors = {};
  if (!name.trim()) errors.name = 'Please enter your name.';
  if (!email.trim()) errors.email = 'Please enter your email.';
  else if (!EMAIL.test(email.trim())) errors.email = 'That email does not look right.';
  if (!webcam || !screen) errors.consent = 'Both consents are required to start.';
  return errors;
}

export default function Onboarding() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', webcam: false, screen: false });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState('');

  const update = (field) => (e) =>
    setForm((f) => ({ ...f, [field]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    setServerError('');
    const found = validateOnboarding(form);
    setErrors(found);
    if (Object.keys(found).length) return; // UC-01: nothing is sent, no clock starts

    setBusy(true);
    try {
      const { data } = await api.start({
        name: form.name.trim(),
        email: form.email.trim(),
        consent: { webcam: form.webcam, screen: form.screen },
      });
      safeStorage.set(keys.token, data.token);
      navigate('/assessment');
    } catch (err) {
      if (err.details && typeof err.details === 'object') setErrors(err.details);
      setServerError(err.status === 0 ? 'You appear to be offline. Check your connection and try again.' : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card narrow">
      <h1>Technical assessment</h1>
      <p className="muted">
        One coding question, <strong>15 minutes</strong>. The clock starts on the server when you press Start and cannot be paused.
      </p>
      <form onSubmit={onSubmit} noValidate>
        <label>
          Full name
          <input name="name" value={form.name} onChange={update('name')} autoComplete="name" aria-invalid={!!errors.name} />
          {errors.name && <span className="field-error">{errors.name}</span>}
        </label>
        <label>
          Email
          <input name="email" type="email" value={form.email} onChange={update('email')} autoComplete="email" aria-invalid={!!errors.email} />
          {errors.email && <span className="field-error">{errors.email}</span>}
        </label>

        <fieldset className="consent">
          <legend>Monitoring consent</legend>
          <p className="muted small">During the assessment we record, and show to reviewers:</p>
          <label className="check">
            <input type="checkbox" name="webcam" checked={form.webcam} onChange={update('webcam')} />
            Webcam snapshots every 30 seconds (a placeholder frame is used if no camera is available).
          </label>
          <label className="check">
            <input type="checkbox" name="screen" checked={form.screen} onChange={update('screen')} />
            Screen activity: when you leave this tab, and the size (not content) of anything you paste.
          </label>
          {errors.consent && <span className="field-error">{errors.consent}</span>}
        </fieldset>

        {serverError && <div className="alert error" role="alert">{serverError}</div>}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? 'Starting…' : 'Start assessment'}
        </button>
      </form>
    </section>
  );
}
