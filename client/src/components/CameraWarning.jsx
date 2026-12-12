import { useEffect, useRef } from 'react';

const TEXT = {
  multiple_faces: {
    title: 'More than one person on camera',
    body: (n) => `The camera check sees ${n ?? 'more than one'} faces. Only you may be in view during the assessment.`,
  },
  phone_detected: {
    title: 'Phone detected',
    body: () => 'The camera check sees a phone. Please put it away until you submit.',
  },
};

/**
 * Shown when the camera check confirms a second face or a phone. The event,
 * a flag and a snapshot of that moment are already recorded for the reviewer.
 */
export default function CameraWarning({ kind, faces, onClose }) {
  const okRef = useRef(null);
  useEffect(() => {
    okRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const t = TEXT[kind];
  if (!t) return null;
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal warn" role="alertdialog" aria-modal="true" aria-labelledby="cam-warn-title" data-testid="camera-warning" data-kind={kind}>
        <h2 id="cam-warn-title">{t.title}</h2>
        <p>{t.body(faces)}</p>
        <p className="muted small">This has been recorded with a snapshot and will be shown to the reviewer.</p>
        <div className="modal-actions">
          <button type="button" className="primary" ref={okRef} onClick={onClose} data-testid="camera-warning-ok">
            Understood
          </button>
        </div>
      </div>
    </div>
  );
}
