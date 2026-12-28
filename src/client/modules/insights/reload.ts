// The dashboard doesn't go stale (SPEC-insights §4, T53): when someone comes back to the page and
// what it shows is five minutes old or more, it's loaded again. Otherwise a page left open overnight
// would show yesterday.
import type { PageVisibility } from '../notifications/poller.ts';

export const staleAfterMs = 5 * 60_000;

/** Calls `reload` as described, until the function it returns is called. */
export function reloadWhenStale(
  reload: () => void,
  { page = document, now = Date.now }: { page?: PageVisibility; now?: () => number } = {},
): () => void {
  let loadedAt = now();
  function onVisibility() {
    if (page.visibilityState !== 'visible' || now() - loadedAt < staleAfterMs) return;
    loadedAt = now();
    reload();
  }
  page.addEventListener('visibilitychange', onVisibility);
  return () => page.removeEventListener('visibilitychange', onVisibility);
}
