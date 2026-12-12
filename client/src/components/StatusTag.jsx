const LABELS = { in_progress: 'In-Progress', submitted: 'Submitted', expired: 'Expired' };

export function StatusTag({ status }) {
  return <span className={`tag status-${status}`}>{LABELS[status] ?? status}</span>;
}

const FLAG_LABELS = {
  excessive_tab_switches: 'Tab switches',
  large_paste: 'Large paste',
  long_absence: 'Long absence',
  late_submission: 'Late',
  missing_snapshots: 'Missing snapshots',
  clock_skew: 'Clock skew',
  corrupt_telemetry: 'Corrupt telemetry',
  phone_detected: 'Phone',
  multiple_faces: 'Multiple faces',
  face_not_visible: 'Face not visible',
  camera_tracking_unavailable: 'No camera check',
};

export function FlagChip({ code, severity = 'medium' }) {
  return <span className={`chip sev-${severity}`} data-flag={code}>{FLAG_LABELS[code] ?? code}</span>;
}

export const scoreClass = (score) => (score >= 80 ? 'good' : score >= 50 ? 'mid' : 'bad');
