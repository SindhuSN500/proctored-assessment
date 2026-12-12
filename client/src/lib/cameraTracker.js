import { CAMERA_TRACKING, EVENT_TYPES, FACE_STATUS, PHONE_STATUS, SNAPSHOT_TRIGGERS } from '../../../shared/constants.js';

/**
 * Turns raw per-frame detections ("2 faces, phone at 0.71") into a small number
 * of stable telemetry events. A new status is only reported once it has held
 * for its confirmation time (CAMERA_TRACKING.CONFIRM_MS), so a blink, a hand
 * passing the lens or a one-frame misdetection does not create an event.
 *
 * Each event's timestamp is when the status *started*, not when it was
 * confirmed, so durations shown to reviewers are accurate. Timestamps are
 * strictly increasing, like the focus tracker's.
 *
 * Pure apart from the injected `emit` and `now`, so it is unit tested with
 * scripted detections instead of a camera.
 */
export function createCameraTracker({ emit, now = () => Date.now(), confirmMs = CAMERA_TRACKING.CONFIRM_MS }) {
  let lastTs = 0;
  let unavailable = false;
  let phoneSeenBefore = false; // per tracker: only report "gone" after a "visible"
  const stamp = (ts) => {
    lastTs = Math.max(ts, lastTs + 1);
    return lastTs;
  };

  // One debounced signal per thing we track.
  function signal(type, confirmFor) {
    let reported = null; // last status sent
    let pending = null; // { key, since, data } waiting to be confirmed
    return (key, data, t) => {
      if (key === reported) {
        pending = null;
        return;
      }
      if (!pending || pending.key !== key) pending = { key, since: t, data };
      else pending.data = data; // keep the latest details (e.g. highest count) while waiting
      if (t - pending.since >= confirmFor(key)) {
        reported = key;
        emit({ type, ts: stamp(pending.since), data: pending.data });
        pending = null;
      }
    };
  }

  const face = signal(EVENT_TYPES.FACE, (status) => confirmMs[status] ?? 1000);
  const phone = signal(EVENT_TYPES.PHONE, (status) => (status === PHONE_STATUS.VISIBLE ? confirmMs.phoneVisible : confirmMs.phoneGone));

  return {
    /** Feed one analysed frame: number of faces and the best phone confidence (0 = none). */
    update({ faces, phoneScore = 0 }) {
      if (unavailable || !Number.isInteger(faces) || faces < 0) return;
      const t = now();
      const status = faces === 0 ? FACE_STATUS.MISSING : faces === 1 ? FACE_STATUS.PRESENT : FACE_STATUS.MULTIPLE;
      face(status, { status, count: faces }, t);
      const seen = phoneScore >= CAMERA_TRACKING.PHONE_MIN_CONFIDENCE;
      const phoneStatus = seen ? PHONE_STATUS.VISIBLE : PHONE_STATUS.GONE;
      if (seen || phoneSeenBefore) phone(phoneStatus, { status: phoneStatus, score: seen ? phoneScore : null }, t);
      if (seen) phoneSeenBefore = true;
    },
    /** Reports once that tracking cannot run (no camera, or the model failed to load). */
    markUnavailable(reason = 'unknown') {
      if (unavailable) return;
      unavailable = true;
      emit({ type: EVENT_TYPES.FACE, ts: stamp(now()), data: { status: FACE_STATUS.UNAVAILABLE, count: 0, reason } });
    },
    get unavailable() {
      return unavailable;
    },
  };
}

/**
 * Which camera events deserve an immediate evidence snapshot: a second face,
 * a phone, or an empty seat. Returns the trigger, or null.
 */
export function evidenceTriggerFor(event) {
  if (event?.type === EVENT_TYPES.FACE && event.data?.status === FACE_STATUS.MULTIPLE) return SNAPSHOT_TRIGGERS.MULTIPLE_FACES;
  if (event?.type === EVENT_TYPES.FACE && event.data?.status === FACE_STATUS.MISSING) return SNAPSHOT_TRIGGERS.NO_FACE;
  if (event?.type === EVENT_TYPES.PHONE && event.data?.status === PHONE_STATUS.VISIBLE) return SNAPSHOT_TRIGGERS.PHONE;
  return null;
}

/** Rate limit for evidence snapshots: at most one per trigger per `gapMs`. */
export function createEvidenceGate({ now = () => Date.now(), gapMs = CAMERA_TRACKING.EVIDENCE_MIN_GAP_MS } = {}) {
  const last = new Map();
  return (trigger) => {
    const t = now();
    if (t - (last.get(trigger) ?? -Infinity) < gapMs) return false;
    last.set(trigger, t);
    return true;
  };
}
