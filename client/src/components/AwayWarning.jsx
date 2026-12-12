import { useEffect, useRef } from 'react';

/**
 * Shown when the candidate comes back after leaving the assessment (another
 * tab, another window, or the page itself). The departure is already recorded;
 * this makes the monitoring visible to the candidate.
 */
export default function AwayWarning({ times, onClose }) {
  const okRef = useRef(null);
  useEffect(() => {
    okRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal warn" role="alertdialog" aria-modal="true" aria-labelledby="away-title" data-testid="away-warning">
        <h2 id="away-title">You left the assessment</h2>
        <p>
          Leaving this tab or window is recorded and shown to the reviewer. You have left{' '}
          <strong data-testid="away-count">{times}</strong> time{times === 1 ? '' : 's'} so far
          {times > 3 ? ', which has been flagged' : ''}.
        </p>
        <p className="muted small">Please stay on this page until you submit. The timer did not stop while you were away.</p>
        <div className="modal-actions">
          <button type="button" className="primary" ref={okRef} onClick={onClose} data-testid="away-ok">
            Back to the test
          </button>
        </div>
      </div>
    </div>
  );
}
