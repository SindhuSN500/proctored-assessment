import { useEffect, useRef } from 'react';
import { TRIGGER_LABELS, describeSnapshot, isEvidence, offsetLabel } from '../lib/snapshots.js';

/**
 * Full-size view of one snapshot. Keyboard: ← / → to move, Esc to close.
 * Focus moves into the dialog and back to the thumbnail that opened it.
 */
export default function SnapshotViewer({ shots, index, startedAt, sessionId, onIndex, onClose }) {
  const closeRef = useRef(null);
  const shot = shots[index];

  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    return () => opener?.focus?.();
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' && index < shots.length - 1) onIndex(index + 1);
      else if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, shots.length, onIndex, onClose]);

  if (!shot) return null;
  const at = shot.clientTs ?? shot.serverTs;
  const text = describeSnapshot(shot, startedAt);
  const fileName = `snapshot-${String(sessionId).slice(0, 8)}-${String(index + 1).padStart(2, '0')}.jpg`;

  return (
    <div className="modal-backdrop" role="presentation" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal viewer" role="dialog" aria-modal="true" aria-labelledby="viewer-title" data-testid="snapshot-viewer">
        <div className="viewer-head">
          <h2 id="viewer-title">
            Snapshot {index + 1} of {shots.length} <span className="muted small">{offsetLabel(at, startedAt)}</span>
          </h2>
          <button type="button" ref={closeRef} onClick={onClose} aria-label="Close snapshot" data-testid="viewer-close">✕</button>
        </div>
        <img src={shot.data.image} alt={text} data-testid="viewer-image" />
        <p className="viewer-caption" data-testid="viewer-caption">
          {isEvidence(shot) && <span className="chip sev-high">{TRIGGER_LABELS[shot.data.trigger]}</span>} {text}.
        </p>
        <div className="modal-actions">
          <button type="button" onClick={() => onIndex(index - 1)} disabled={index === 0} data-testid="viewer-prev">← Previous</button>
          <a className="button" href={shot.data.image} download={fileName} data-testid="viewer-download">Download</a>
          <button type="button" onClick={() => onIndex(index + 1)} disabled={index === shots.length - 1} data-testid="viewer-next">Next →</button>
        </div>
      </div>
    </div>
  );
}
