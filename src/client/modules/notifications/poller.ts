// Checking for notifications (SPEC-notifications §6). There are no websockets on shared hosting, so
// the browser asks for the unread count:
// - when the bell appears, every 60 seconds while the page is visible, and at once when it becomes
//   visible again; a hidden tab makes no requests at all
// - at once after marking anything read (`refresh`)
// - a slow answer that a newer one overtook is dropped, so the count never goes back in time
// - on 401 it stops for good, and the app's usual signed-out handling takes over
// Any other failure (offline, a 500) just waits for the next minute.
import { ApiError } from '../../lib/api.ts';

export const pollIntervalMs = 60_000;

/** The parts of `document` the poller uses, so tests can give their own. */
export interface PageVisibility {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

export interface PollerOptions {
  fetchUnread: () => Promise<number>;
  onUnread: (unread: number) => void;
  onSignedOut: () => void;
  page?: PageVisibility;
  intervalMs?: number;
}

export interface Poller {
  /** Checks now, as after marking something read, and starts the minute again. */
  refresh(): void;
  stop(): void;
}

export function startPolling({
  fetchUnread,
  onUnread,
  onSignedOut,
  page = document,
  intervalMs = pollIntervalMs,
}: PollerOptions): Poller {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;
  let stopped = false;

  const visible = () => page.visibilityState === 'visible';

  function schedule() {
    clearTimeout(timer);
    timer = visible() && !stopped ? setTimeout(check, intervalMs) : undefined;
  }

  function stop() {
    stopped = true;
    clearTimeout(timer);
    page.removeEventListener('visibilitychange', onVisibility);
  }

  function check() {
    if (stopped || !visible()) return;
    const run = ++latest;
    schedule();
    fetchUnread()
      .then((unread) => {
        if (run === latest && !stopped) onUnread(unread);
      })
      .catch((error: unknown) => {
        if (stopped || !(error instanceof ApiError) || error.status !== 401) return;
        stop();
        onSignedOut();
      });
  }

  function onVisibility() {
    if (visible()) check();
    else schedule(); // clears the timer
  }

  page.addEventListener('visibilitychange', onVisibility);
  check();
  return { refresh: check, stop };
}
