import { EVENT_TYPES } from '../../../shared/constants.js';

/**
 * Turns noisy browser signals (window blur/focus and visibilitychange often
 * fire together, and in either order) into a clean alternating sequence:
 * blur, focus, blur, focus... with strictly increasing timestamps.
 * This is what keeps rapid tab switching from producing overlapping pairs (UC-02).
 */
export function createFocusTracker({ emit, now = () => Date.now(), initiallyFocused = true }) {
  let focused = initiallyFocused;
  let lastTs = 0;

  const stamp = () => {
    lastTs = Math.max(now(), lastTs + 1);
    return lastTs;
  };

  return {
    lost(reason = 'window') {
      if (!focused) return false;
      focused = false;
      emit({ type: EVENT_TYPES.BLUR, ts: stamp(), data: { reason } });
      return true;
    },
    regained(reason = 'window') {
      if (focused) return false;
      focused = true;
      emit({ type: EVENT_TYPES.FOCUS, ts: stamp(), data: { reason } });
      return true;
    },
    get isFocused() {
      return focused;
    },
  };
}

/** Wires a tracker to the real DOM. Returns a cleanup function. */
export function attachFocusListeners(tracker, win = window, doc = document) {
  const onBlur = () => tracker.lost('window');
  const onFocus = () => tracker.regained('window');
  const onVisibility = () => (doc.visibilityState === 'hidden' ? tracker.lost('visibility') : tracker.regained('visibility'));
  win.addEventListener('blur', onBlur);
  win.addEventListener('focus', onFocus);
  doc.addEventListener('visibilitychange', onVisibility);
  return () => {
    win.removeEventListener('blur', onBlur);
    win.removeEventListener('focus', onFocus);
    doc.removeEventListener('visibilitychange', onVisibility);
  };
}
