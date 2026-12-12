import { EVENT_TYPES, FACE_STATUS, FLAG_THRESHOLDS, PHONE_STATUS } from '../../../shared/constants.js';
import { TRIGGER_LABELS } from '../lib/snapshots.js';
import ErrorBoundary from './ErrorBoundary.jsx';
import { languageLabel } from '../../../shared/languages.js';

const fmtOffset = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `+${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function describe(e) {
  switch (e.type) {
    case EVENT_TYPES.BLUR:
      return e.data?.reason === 'navigation'
        ? { icon: '↗', label: 'Left the assessment page (reload, link or closed tab)', tone: 'warn' }
        : { icon: '↗', label: e.data?.reason === 'visibility' ? 'Switched to another tab' : 'Left the window', tone: 'warn' };
    case EVENT_TYPES.FOCUS:
      return { icon: '↙', label: e.data?.reason === 'navigation' ? 'Came back to the assessment page' : 'Returned to the test', tone: 'neutral' };
    case EVENT_TYPES.PASTE: {
      const len = e.data?.length ?? 0;
      const big = len > FLAG_THRESHOLDS.LARGE_PASTE_CHARS;
      const detail = e.data?.readable === false ? 'clipboard unreadable' : `${len} chars`;
      return { icon: '📋', label: `Pasted into editor (${detail})`, tone: big ? 'bad' : 'warn' };
    }
    case EVENT_TYPES.SNAPSHOT:
      return {
        icon: '📷',
        label:
          (e.data?.source === 'webcam' ? 'Webcam snapshot' : 'Mock capture (no camera: synthetic frame)') +
          (e.data?.trigger && TRIGGER_LABELS[e.data.trigger] ? `: ${TRIGGER_LABELS[e.data.trigger]}` : ''),
        tone: e.data?.trigger && e.data.trigger !== 'returned' ? 'warn' : 'neutral',
        image: e.data?.image,
      };
    case EVENT_TYPES.FACE: {
      const s = e.data?.status;
      if (s === FACE_STATUS.PRESENT) return { icon: '🙂', label: 'Face in view', tone: 'neutral' };
      if (s === FACE_STATUS.MISSING) return { icon: '⊘', label: 'No face on camera', tone: 'warn' };
      if (s === FACE_STATUS.MULTIPLE) return { icon: '👥', label: `${e.data?.count ?? 'Several'} faces on camera`, tone: 'bad' };
      return { icon: '⚠', label: `Camera tracking unavailable${e.data?.reason ? ` (${e.data.reason.replace('_', ' ')})` : ''}`, tone: 'warn' };
    }
    case EVENT_TYPES.PHONE:
      return e.data?.status === PHONE_STATUS.VISIBLE
        ? { icon: '📱', label: `Phone seen on camera${e.data?.score ? ` (${Math.round(e.data.score * 100)}% confidence)` : ''}`, tone: 'bad' }
        : { icon: '📱', label: 'Phone no longer in view', tone: 'neutral' };
    case EVENT_TYPES.LANGUAGE:
      return { icon: '⇄', label: `Switched language: ${languageLabel(e.data?.from)} → ${languageLabel(e.data?.to)}`, tone: 'neutral' };
    case EVENT_TYPES.RESUMED:
      return { icon: '⟳', label: 'Page reloaded / session resumed', tone: 'warn' };
    default:
      return { icon: '?', label: e.type, tone: 'neutral' };
  }
}

function Row({ event, startedAt, onOpenSnapshot }) {
  const when = event.clientTs ?? event.serverTs;
  if (event.corrupt) {
    return (
      <li className="tl-item tone-corrupt" data-testid="timeline-corrupt">
        <span className="tl-time">{when ? fmtOffset(when - startedAt) : '--:--'}</span>
        <span className="tl-icon">⚠</span>
        <span>Unreadable telemetry event <span className="muted small">({event.corruptReason ?? 'invalid'}; type “{event.type}”)</span></span>
      </li>
    );
  }
  const d = describe(event);
  return (
    <li className={`tl-item tone-${d.tone}`} data-testid={`timeline-${event.type}`}>
      <span className="tl-time" title={new Date(when).toLocaleString()}>{fmtOffset(when - startedAt)}</span>
      <span className="tl-icon">{d.icon}</span>
      <span>{d.label}</span>
      {d.image && (
        <button type="button" className="tl-thumb-btn" onClick={() => onOpenSnapshot?.(event.id)} aria-label="Open this snapshot full size">
          <img className="tl-thumb" src={d.image} alt="" loading="lazy" />
        </button>
      )}
    </li>
  );
}

export default function Timeline({ events, startedAt, onOpenSnapshot }) {
  if (!Array.isArray(events) || events.length === 0) {
    return <p className="muted" data-testid="timeline-empty">No telemetry was recorded for this session.</p>;
  }
  return (
    <ol className="timeline" data-testid="timeline">
      {events.map((e, i) => (
        <ErrorBoundary key={e?.id ?? i} fallback={<li className="tl-item tone-corrupt">⚠ Could not display this event</li>}>
          <Row event={e} startedAt={startedAt} onOpenSnapshot={onOpenSnapshot} />
        </ErrorBoundary>
      ))}
    </ol>
  );
}
