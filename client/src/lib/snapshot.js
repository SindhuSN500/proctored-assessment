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
 * otherwise a synthetic canvas frame (initials + time + frame number).
 */
export function captureFrame({ video, label, frameNo, now = Date.now() }) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  let source = 'synthetic';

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
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label.slice(0, 2).toUpperCase(), W / 2, 58);
    ctx.font = '11px monospace';
    ctx.fillText(new Date(now).toLocaleTimeString(), W / 2, 86);
    ctx.fillText(`synthetic frame #${frameNo}`, W / 2, 102);
  }
  ctx.fillStyle = '#e11d48';
  ctx.beginPath();
  ctx.arc(10, 10, 4, 0, Math.PI * 2);
  ctx.fill();

  return { type: EVENT_TYPES.SNAPSHOT, ts: now, data: { image: canvas.toDataURL('image/jpeg', 0.6), source } };
}
