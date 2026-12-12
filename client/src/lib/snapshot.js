import { EVENT_TYPES } from '../../../shared/constants.js';

const W = 320; // big enough to see who is on camera when the reviewer opens it
const H = 240;

/**
 * Tries to open the webcam. Returns a MediaStream or null; never throws, since
 * a denied or missing camera must fall back to synthetic frames rather than
 * block the assessment.
 */
export async function openWebcam(timeoutMs = 8000) {
  try {
    if (!navigator.mediaDevices?.getUserMedia) return null;
    // Some environments leave the permission prompt pending forever; don't wait on it.
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs));
    return await Promise.race([navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 }, audio: false }), timeout]);
  } catch {
    return null;
  }
}

const TRIGGER_TEXT = {
  multiple_faces: (faces) => `${faces ?? 2}+ FACES ON CAMERA`,
  phone_detected: () => 'PHONE DETECTED',
  face_missing: () => 'NO FACE ON CAMERA',
  returned: () => 'RETURNED TO THE TEST',
};

/**
 * Captures one JPEG frame: from the live <video> if a webcam is on, otherwise a
 * synthetic "MOCK CAPTURE" canvas frame. Every frame is stamped with the
 * capture time and the first 8 characters of the session id, drawn on the
 * image and sent as data, so the server can check it belongs to the session.
 * `trigger` marks an evidence snapshot (taken because of a camera problem) and
 * is drawn as a red banner; `faces` is the face count the camera check saw.
 */
export function captureFrame({ video, label, frameNo, sessionId = '', trigger, faces, now = Date.now() }) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  let source = 'synthetic';
  const session = String(sessionId).slice(0, 8);

  if (video && video.readyState >= 2 && video.videoWidth) {
    ctx.drawImage(video, 0, 0, W, H);
    source = 'webcam';
  } else {
    const hue = (frameNo * 47) % 360;
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, `hsl(${hue} 45% 32%)`);
    g.addColorStop(1, `hsl(${(hue + 60) % 360} 45% 18%)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('MOCK CAPTURE', W / 2, 52);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.fillText(label.slice(0, 2).toUpperCase(), W / 2, 128);
    ctx.font = '16px monospace';
    ctx.fillText(`no camera \u00b7 frame #${frameNo}`, W / 2, 166);
  }
  if (trigger && TRIGGER_TEXT[trigger]) {
    ctx.fillStyle = trigger === 'returned' ? 'rgba(37,99,235,0.85)' : 'rgba(220,38,38,0.88)';
    ctx.fillRect(0, 0, W, 28);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(TRIGGER_TEXT[trigger](faces), W / 2, 19);
  }
  // Stamp: capture time and session, on a dark strip so it is readable on any frame.
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, H - 24, W, 24);
  ctx.fillStyle = '#fff';
  ctx.font = '13px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${new Date(now).toLocaleTimeString()}  session ${session}`, 8, H - 8);

  return {
    type: EVENT_TYPES.SNAPSHOT,
    ts: now,
    data: {
      image: canvas.toDataURL('image/jpeg', 0.7),
      source,
      ...(session ? { session } : {}),
      ...(trigger ? { trigger } : {}),
      ...(Number.isInteger(faces) ? { faces } : {}),
    },
  };
}
