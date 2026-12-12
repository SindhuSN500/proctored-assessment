import {
  EVENT_TYPES,
  FACE_STATUS,
  PHONE_STATUS,
  FLAG_THRESHOLDS,
  SNAPSHOT_INTERVAL_MS,
  SUBMISSION_TIMING,
} from '../../shared/constants.js';

/**
 * Timestamp used for ordering. Events are batched, so the client time says when
 * something happened; server receipt time is the fallback. Big disagreements
 * between the two are surfaced as a `clock_skew` flag.
 */
export const eventTime = (e) => e.clientTs ?? e.serverTs ?? 0;

/**
 * Pairs blur → focus into "away" intervals. Unmatched blurs (session ended
 * while away) get `end: null`. Duplicate blurs are ignored so a noisy client
 * cannot double-count.
 */
export function buildAwayIntervals(events) {
  const intervals = [];
  let open = null;
  for (const e of [...events].sort((a, b) => eventTime(a) - eventTime(b))) {
    if (e.corrupt) continue;
    if (e.type === EVENT_TYPES.BLUR && !open) open = { start: eventTime(e), end: null };
    else if (e.type === EVENT_TYPES.FOCUS && open) {
      open.end = Math.max(open.start, eventTime(e));
      intervals.push(open);
      open = null;
    }
  }
  if (open) intervals.push(open);
  return intervals;
}

/**
 * Turns a stream of status events (each saying "from now on the status is X")
 * into intervals during which `isActive(status)` held. An interval still open
 * at the end of the session runs until `endTs`.
 */
export function statusIntervals(events, type, isActive, endTs) {
  const intervals = [];
  let open = null;
  for (const e of [...events].filter((x) => x.type === type && !x.corrupt).sort((a, b) => eventTime(a) - eventTime(b))) {
    const active = isActive(e.data?.status);
    if (active && !open) open = { start: eventTime(e), end: null, data: e.data };
    else if (!active && open) {
      open.end = Math.max(open.start, eventTime(e));
      intervals.push(open);
      open = null;
    }
  }
  if (open) intervals.push({ ...open, end: Math.max(open.start, endTs) });
  return intervals;
}

/**
 * Pure heuristic over a session and its normalized events. Returns the flags a
 * reviewer should look at plus a 0-100 integrity score. Kept deterministic so it
 * can be unit tested without a database.
 */
export function aggregateFlags({ session, events, nowMs }) {
  const valid = events.filter((e) => !e.corrupt);
  const blurs = valid.filter((e) => e.type === EVENT_TYPES.BLUR);
  const pastes = valid.filter((e) => e.type === EVENT_TYPES.PASTE);
  const snapshots = valid.filter((e) => e.type === EVENT_TYPES.SNAPSHOT);
  const largePastes = pastes.filter((e) => (e.data?.length ?? 0) > FLAG_THRESHOLDS.LARGE_PASTE_CHARS);
  const corrupt = events.filter((e) => e.corrupt);
  // Switching language is normal and never flagged; it is reported for context only.
  const languageSwitches = valid
    .filter((e) => e.type === EVENT_TYPES.LANGUAGE)
    .sort((a, b) => eventTime(a) - eventTime(b));

  const sessionEnd = session.submittedAt ?? Math.min(nowMs, session.expiresAt);
  const intervals = buildAwayIntervals(valid);
  const awayMs = intervals.reduce((sum, i) => sum + ((i.end ?? sessionEnd) - i.start), 0);

  const activeMs = Math.max(0, sessionEnd - session.startedAt);
  const expectedSnapshots = Math.floor(activeMs / SNAPSHOT_INTERVAL_MS);
  const missingSnapshots = Math.max(0, expectedSnapshots - snapshots.length - 1); // 1 interval of slack

  // Live camera tracking.
  const faceEvents = valid.filter((e) => e.type === EVENT_TYPES.FACE);
  const missingFace = statusIntervals(valid, EVENT_TYPES.FACE, (s) => s === FACE_STATUS.MISSING, sessionEnd);
  const multipleFaces = statusIntervals(valid, EVENT_TYPES.FACE, (s) => s === FACE_STATUS.MULTIPLE, sessionEnd);
  const phones = statusIntervals(valid, EVENT_TYPES.PHONE, (s) => s === PHONE_STATUS.VISIBLE, sessionEnd);
  const faceMissingMs = missingFace.reduce((sum, i) => sum + (i.end - i.start), 0);
  const trackingUnavailable = faceEvents.some((e) => e.data?.status === FACE_STATUS.UNAVAILABLE);
  const cameraTracking = trackingUnavailable ? 'unavailable' : faceEvents.length ? 'active' : 'not_reported';

  const skewed = valid.filter(
    (e) => e.clientTs != null && e.serverTs != null && Math.abs(e.serverTs - e.clientTs) > FLAG_THRESHOLDS.CLOCK_SKEW_MS,
  );

  const flags = [];
  if (blurs.length > FLAG_THRESHOLDS.MAX_TAB_SWITCHES) {
    flags.push(flag('excessive_tab_switches', 'high', `${blurs.length} tab switches (limit ${FLAG_THRESHOLDS.MAX_TAB_SWITCHES})`));
  }
  if (largePastes.length) {
    const biggest = Math.max(...largePastes.map((e) => e.data.length));
    flags.push(flag('large_paste', 'high', `${largePastes.length} paste(s) over ${FLAG_THRESHOLDS.LARGE_PASTE_CHARS} chars (largest ${biggest})`));
  }
  if (awayMs > FLAG_THRESHOLDS.LONG_ABSENCE_MS) {
    flags.push(flag('long_absence', 'medium', `${Math.round(awayMs / 1000)}s spent away from the tab`));
  }
  if (session.submissionTiming === SUBMISSION_TIMING.LATE) {
    flags.push(flag('late_submission', 'high', 'Submitted after the deadline and grace window'));
  }
  if (missingSnapshots > 0) {
    flags.push(flag('missing_snapshots', 'medium', `${missingSnapshots} expected snapshot(s) missing`));
  }
  if (skewed.length) {
    flags.push(flag('clock_skew', 'medium', `${skewed.length} event(s) with client clock far from server clock`));
  }
  if (phones.length) {
    const best = Math.max(...phones.map((p) => p.data?.score ?? 0));
    flags.push(flag('phone_detected', 'high', `Phone seen on camera ${phones.length} time(s)${best ? ` (confidence up to ${Math.round(best * 100)}%)` : ''}`));
  }
  if (multipleFaces.length) {
    const most = Math.max(...multipleFaces.map((i) => i.data?.count ?? 2));
    flags.push(flag('multiple_faces', 'high', `More than one face on camera ${multipleFaces.length} time(s) (up to ${most})`));
  }
  if (faceMissingMs > FLAG_THRESHOLDS.FACE_MISSING_MS) {
    flags.push(flag('face_not_visible', 'medium', `No face on camera for ${Math.round(faceMissingMs / 1000)}s in total`));
  }
  if (trackingUnavailable) {
    flags.push(flag('camera_tracking_unavailable', 'low', 'Live face and phone tracking could not run (no camera or detector failed)'));
  }
  if (corrupt.length) {
    flags.push(flag('corrupt_telemetry', 'low', `${corrupt.length} event(s) could not be read`));
  }

  // Events a reviewer would count as individually suspicious.
  // A stretch without a face counts once it lasts FACE_MISSING_EVENT_MS (a glance away does not).
  const longFaceMissing = missingFace.filter((i) => i.end - i.start >= FLAG_THRESHOLDS.FACE_MISSING_EVENT_MS);
  const flaggedEventCount =
    blurs.length + largePastes.length + corrupt.length + phones.length + multipleFaces.length + longFaceMissing.length;
  const evidenceSnapshots = snapshots.filter((e) => e.data?.trigger && e.data.trigger !== 'returned').length;

  const penalty =
    blurs.length * 5 +
    largePastes.length * 15 +
    (awayMs > FLAG_THRESHOLDS.LONG_ABSENCE_MS ? 10 : 0) +
    (session.submissionTiming === SUBMISSION_TIMING.LATE ? 20 : 0) +
    Math.min(missingSnapshots, 5) * 2 +
    (skewed.length ? 10 : 0) +
    phones.length * 20 +
    multipleFaces.length * 15 +
    (faceMissingMs > FLAG_THRESHOLDS.FACE_MISSING_MS ? 10 : 0);

  return {
    flags,
    flaggedEventCount,
    integrityScore: Math.max(0, 100 - penalty),
    stats: {
      tabSwitches: blurs.length,
      pastes: pastes.length,
      largePastes: largePastes.length,
      snapshots: snapshots.length,
      expectedSnapshots,
      awayMs,
      corruptEvents: corrupt.length,
      languageSwitches: languageSwitches.length,
      cameraTracking,
      faceMissingMs,
      multipleFaceEvents: multipleFaces.length,
      phoneDetections: phones.length,
      faceMissingEvents: longFaceMissing.length,
      evidenceSnapshots,
    },
    /** Language the candidate last switched to, for sessions that are not submitted yet. */
    lastSelectedLanguage: languageSwitches.at(-1)?.data?.to ?? null,
    awayIntervals: intervals,
  };
}

const flag = (code, severity, message) => ({ code, severity, message });
