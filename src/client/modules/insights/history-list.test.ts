import { describe, expect, it } from 'vitest';
import type { CustomerHistory, HistoryEntry } from '../../../shared/insights/history.ts';
import { withOlderEntries } from './history-list.ts';

const note = (id: string): HistoryEntry => ({
  kind: 'note',
  id,
  at: '2027-01-13T09:00',
  text: id,
  author: null,
});
const page = (ids: readonly string[], next: string | null): CustomerHistory => ({
  timeZone: 'Europe/Stockholm',
  entries: ids.map(note),
  next,
});
const first: CustomerHistory = { ...page(['e', 'd'], 'd'), comingUp: { total: 0, items: [] } };
const ids = ({ entries }: CustomerHistory) => entries.map(({ id }) => id);

describe('older entries', () => {
  it('come after those that are shown, and what’s coming up stays', () => {
    const shown = withOlderEntries(first, page(['c', 'b'], 'b'), 'd');
    expect(ids(shown)).toEqual(['e', 'd', 'c', 'b']);
    expect(shown.next).toBe('b');
    expect(shown.comingUp).toEqual({ total: 0, items: [] });
  });

  it('are shown once, also when one was moved to another day in between', () => {
    expect(ids(withOlderEntries(first, page(['c', 'e'], null), 'd'))).toEqual(['e', 'd', 'c']);
  });

  it('are left out when they were asked for with another mark', () => {
    expect(withOlderEntries(first, page(['c'], null), 'b')).toBe(first);
  });
});
