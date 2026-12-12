import { useCallback, useState } from 'react';
import { keys, safeStorage } from '../lib/storage.js';

/** Asks for the reviewer key once per browser and passes it down. */
export function useReviewerKey() {
  const [key, setKey] = useState(() => safeStorage.get(keys.reviewerKey, ''));
  // Stable callbacks: pages list these as effect dependencies.
  const save = useCallback((k) => {
    safeStorage.set(keys.reviewerKey, k);
    setKey(k);
  }, []);
  const clear = useCallback(() => {
    safeStorage.remove(keys.reviewerKey);
    setKey('');
  }, []);
  return { key, save, clear };
}

export function ReviewerKeyForm({ onSave, error }) {
  const [value, setValue] = useState('');
  return (
    <section className="card narrow">
      <h1>Reviewer access</h1>
      <p className="muted">Enter the reviewer key (set with REVIEWER_KEY on the server; the local default is shown in the README).</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onSave(value.trim());
        }}
      >
        <label>
          Reviewer key
          <input name="reviewerKey" type="password" value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
        {error && <div className="alert error">{error}</div>}
        <button className="primary" type="submit">Continue</button>
      </form>
    </section>
  );
}
