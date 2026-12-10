// The wait after too many tries (RATE-1): a tick a second until the time the server asked for is
// over. Sign-in, its code step and re-authentication show it on their button.
import { useCallback, useEffect, useState } from 'react';

/** `95` → `1:35`. Western digits in every language (DESIGN.md). */
export function minutesAndSeconds(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function useCountdown(): { secondsLeft: number; start: (seconds: number) => void } {
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(0);
  const secondsLeft = Math.max(0, Math.ceil((waitUntil - now) / 1000));

  useEffect(() => {
    if (secondsLeft === 0) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft, now]);

  const start = useCallback((seconds: number) => {
    const at = Date.now();
    setNow(at);
    setWaitUntil(at + seconds * 1000);
  }, []);

  return { secondsLeft, start };
}
