import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { keys, safeStorage } from '../lib/storage.js';

export default function Done() {
  const { state } = useLocation();
  useEffect(() => {
    safeStorage.remove(keys.token);
    safeStorage.remove('pa.sessionCache');
  }, []);

  return (
    <section className="card narrow" data-testid="done">
      <h1>Submission received</h1>
      {state?.submissionReason === 'auto' ? (
        <p>Time ran out, so your answer was submitted automatically.</p>
      ) : (
        <p>Thanks. Your solution has been submitted.</p>
      )}
      {state?.late && <div className="alert warn">This submission arrived after the deadline and has been marked as late.</div>}
      <p className="muted">You can close this tab. <Link to="/">Back to start</Link></p>
    </section>
  );
}
