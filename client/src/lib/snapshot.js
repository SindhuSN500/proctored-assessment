import { EVENT_TYPES } from '../../../shared/constants.js';

const W = 160;
const H = 120;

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

/**
 * Captures one small JPEG frame: from the live <video> if a webcam is on,
 * otherwise a synthetic "MOCK CAPTURE" canvas frame (initials + frame number).
 * Every frame is stamped with the capture time and the first 8 characters of
 * the session id, both drawn on the image and sent as data, so the server can
 * check the snapshot belongs to the session that uploads it.
 */
export function captureFrame({ video, label, frameNo, sessionId = '', now = Date.now() }) {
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
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText('MOCK CAPTURE', W / 2, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.fillText(label.slice(0, 2).toUpperCase(), W / 2, 62);
    ctx.font = '10px monospace';
    ctx.fillText(`no camera · frame #${frameNo}`, W / 2, 82);
  }
  // Stamp: capture time and session, on a dark strip so it is readable on any frame.
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, H - 16, W, 16);
  ctx.fillStyle = '#fff';
  ctx.font = '9px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${new Date(now).toLocaleTimeString()}  ${session}`, 4, H - 5);
  ctx.fillStyle = '#e11d48';
  ctx.beginPath();
  ctx.arc(10, 10, 4, 0, Math.PI * 2);
  ctx.fill();

  return {
    type: EVENT_TYPES.SNAPSHOT,
    ts: now,
    data: { image: canvas.toDataURL('image/jpeg', 0.6), source, ...(session ? { session } : {}) },
  };
}
