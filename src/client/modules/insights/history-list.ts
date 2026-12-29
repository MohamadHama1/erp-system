// What the history shows once older entries are loaded (SPEC-insights §6, T55).
import type { CustomerHistory, HistoryPage } from '../../../shared/insights/history.ts';

/**
 * An older page after what's shown, unless that has started over meanwhile. An appointment that was
 * moved to an earlier day in between is in both: it stays where it was until the page is loaded again.
 */
export function withOlderEntries(
  shown: CustomerHistory,
  { entries, next }: HistoryPage,
  askedWith: string,
): CustomerHistory {
  if (shown.next !== askedWith) return shown;
  const here = new Set(shown.entries.map(({ id }) => id));
  return {
    ...shown,
    entries: [...shown.entries, ...entries.filter(({ id }) => !here.has(id))],
    next,
  };
}
