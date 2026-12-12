import { useEffect, useRef, useState } from 'react';
import { clientRemainingMs } from '../../../shared/timing.js';

/**
 * Countdown driven by the server's expiresAt plus a measured clock offset.
 * Calls onExpire exactly once when it reaches zero.
 */
export function useCountdown({ expiresAt, offsetMs, onExpire }) {
  const [remaining, setRemaining] = useState(() =>
    expiresAt ? clientRemainingMs({ expiresAt, offsetMs }, Date.now()) : null,
  );
  const fired = useRef(false);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    if (!expiresAt) return undefined;
    fired.current = false;
    const tick = () => {
      const ms = clientRemainingMs({ expiresAt, offsetMs }, Date.now());
      setRemaining(ms);
      if (ms <= 0 && !fired.current) {
        fired.current = true;
        onExpireRef.current?.();
      }
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [expiresAt, offsetMs]);

  return remaining;
}
