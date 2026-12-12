import { useState } from 'react';
import { TRIGGER_LABELS, describeSnapshot, isEvidence, offsetLabel } from '../lib/snapshots.js';

/**
 * All snapshots of a session in capture order. Each is a button that opens the
 * full-size viewer. Evidence snapshots (taken because the camera check saw a
 * second face, a phone or no face) are outlined in red and can be shown alone.
 */
export default function SnapshotGallery({ shots, startedAt, onOpen }) {
  const [onlyEvidence, setOnlyEvidence] = useState(false);
  if (!shots.length) return <p className="muted" data-testid="gallery-empty">No snapshots were received for this session.</p>;
  const evidenceCount = shots.filter(isEvidence).length;
  const shown = shots.map((e, i) => ({ e, i })).filter(({ e }) => !onlyEvidence || isEvidence(e));

  return (
    <>
      <div className="gallery-bar">
        <span className="muted small" data-testid="gallery-summary">
          {shots.length} snapshot{shots.length === 1 ? '' : 's'}, {evidenceCount} taken because of a camera problem
        </span>
        {evidenceCount > 0 && (
          <label className="small">
            <input type="checkbox" checked={onlyEvidence} onChange={(ev) => setOnlyEvidence(ev.target.checked)} data-testid="gallery-evidence-only" />{' '}
            Show only these
          </label>
        )}
      </div>
      <ul className="gallery" data-testid="snapshot-gallery">
        {shown.map(({ e, i }) => {
          const at = e.clientTs ?? e.serverTs;
          const mock = e.data.source !== 'webcam';
          const evidence = isEvidence(e);
          return (
            <li key={e.id} className={`shot${evidence ? ' evidence' : ''}`} data-testid="gallery-item">
              <button type="button" onClick={() => onOpen(i)} aria-label={`Open snapshot ${i + 1}: ${describeSnapshot(e, startedAt)}`}>
                <img src={e.data.image} alt="" loading="lazy" />
              </button>
              <div className="shot-caption">
                {evidence ? (
                  <span className="chip sev-high" data-testid="gallery-trigger">{TRIGGER_LABELS[e.data.trigger]}</span>
                ) : (
                  <span className={`chip ${mock ? 'sev-low' : 'sev-ok'}`}>{mock ? 'Mock capture' : 'Webcam'}</span>
                )}
                <span className="muted small" title={new Date(at).toLocaleString()}>
                  {offsetLabel(at, startedAt)} · {new Date(at).toLocaleTimeString()}
                  {Number.isInteger(e.data.faces) ? ` · ${e.data.faces} face${e.data.faces === 1 ? '' : 's'}` : ''}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
