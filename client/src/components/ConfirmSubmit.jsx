import { useEffect, useRef } from 'react';

/**
 * In-page confirmation before a manual submit (not window.confirm, which would
 * block the page and its timers). Only "Keep working" or Escape closes it: a
 * click on the backdrop does not, because the second click of a double-click on
 * Submit lands there (BUG-13). Focus starts on "Keep working" so an accidental
 * Enter does not submit.
 */
export default function ConfirmSubmit({ languageLabel, onConfirm, onCancel }) {
  const cancelRef = useRef(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        data-testid="confirm-submit"
      >
        <h2 id="confirm-title">Submit your solution?</h2>
        <p>
          You are submitting your <strong>{languageLabel}</strong> code. You can submit only once, and the editor will be locked afterwards.
        </p>
        <div className="modal-actions">
          <button type="button" ref={cancelRef} onClick={onCancel} data-testid="confirm-cancel">Keep working</button>
          <button type="button" className="primary" onClick={onConfirm} data-testid="confirm-submit-yes">Submit</button>
        </div>
      </div>
    </div>
  );
}
