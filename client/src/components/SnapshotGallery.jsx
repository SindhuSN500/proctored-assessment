/**
 * All snapshots of a session in capture order, with the time and whether each
 * is a real webcam frame or a synthetic mock capture.
 */
export default function SnapshotGallery({ events, startedAt }) {
  const shots = (Array.isArray(events) ? events : []).filter((e) => !e.corrupt && e.type === 'snapshot_capture' && e.data?.image);
  if (!shots.length) return <p className="muted" data-testid="gallery-empty">No snapshots were received for this session.</p>;
  return (
    <div className="gallery" data-testid="snapshot-gallery">
      {shots.map((e) => {
        const at = e.clientTs ?? e.serverTs;
        const mock = e.data.source !== 'webcam';
        const offset = Math.max(0, Math.round((at - startedAt) / 1000));
        return (
          <figure key={e.id} className="shot" data-testid="gallery-item">
            <img src={e.data.image} alt={mock ? 'Mock capture' : 'Webcam snapshot'} loading="lazy" />
            <figcaption>
              <span className={`chip ${mock ? 'sev-low' : 'sev-ok'}`}>{mock ? 'Mock capture' : 'Webcam'}</span>
              <span className="muted small" title={new Date(at).toLocaleString()}>
                +{String(Math.floor(offset / 60)).padStart(2, '0')}:{String(offset % 60).padStart(2, '0')} · {new Date(at).toLocaleTimeString()}
              </span>
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}
