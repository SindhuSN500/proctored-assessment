import { EVENT_TYPES } from '../../../shared/constants.js';

/**
 * Builds a clipboard_paste event from a paste DOM event without ever throwing.
 * Some browsers/permission states deny clipboard reads; in that case we still
 * log the paste, with readable:false, so the attempt is not lost (UC-03).
 * Only the length is recorded, never the pasted content.
 */
export function pasteEventFrom(domEvent, now = Date.now()) {
  let length = 0;
  let readable = true;
  try {
    const text = domEvent?.clipboardData?.getData?.('text/plain') ?? domEvent?.clipboardData?.getData?.('text');
    if (typeof text === 'string') length = text.length;
    else readable = false;
  } catch {
    readable = false;
  }
  return { type: EVENT_TYPES.PASTE, ts: now, data: { length, readable } };
}
