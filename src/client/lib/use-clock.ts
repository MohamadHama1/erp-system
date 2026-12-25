// What the clock shows in a time zone, `2027-01-12T09:41`, kept up to date: for the line at the current
// time in the calendar (T48). It only changes when the minute does, so nothing is drawn for nothing.
import { useCallback, useSyncExternalStore } from 'react';
import { clockIn } from '../../shared/time-zone.ts';

const checkEveryMs = 5_000;

const subscribe = (changed: () => void) => {
  const timer = window.setInterval(changed, checkEveryMs);
  return () => window.clearInterval(timer);
};

export function useClock(timeZone: string): string {
  return useSyncExternalStore(
    subscribe,
    useCallback(() => clockIn(timeZone, new Date()), [timeZone]),
  );
}
