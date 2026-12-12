/** Helpers for showing snapshot events to reviewers. */

export const TRIGGER_LABELS = {
  multiple_faces: 'More than one face',
  phone_detected: 'Phone detected',
  face_missing: 'No face',
  returned: 'Returned to test',
};

export function snapshotsOf(events) {
  return (Array.isArray(events) ? events : []).filter((e) => !e?.corrupt && e.type === 'snapshot_capture' && e.data?.image);
}

export const isEvidence = (e) => Boolean(e?.data?.trigger) && e.data.trigger !== 'returned';

export function offsetLabel(at, startedAt) {
  const s = Math.max(0, Math.round((at - startedAt) / 1000));
  return `+${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** One sentence describing a snapshot, used as its alt text and caption. */
export function describeSnapshot(e, startedAt) {
  const at = e.clientTs ?? e.serverTs;
  const parts = [e.data.source === 'webcam' ? 'Webcam snapshot' : 'Mock capture (no camera)'];
  parts.push(`taken ${new Date(at).toLocaleTimeString()} (${offsetLabel(at, startedAt)} into the test)`);
  if (e.data.trigger) parts.push(`because: ${TRIGGER_LABELS[e.data.trigger] ?? e.data.trigger}`);
  if (Number.isInteger(e.data.faces)) parts.push(`${e.data.faces} face${e.data.faces === 1 ? '' : 's'} seen by the camera check`);
  return parts.join(', ');
}
