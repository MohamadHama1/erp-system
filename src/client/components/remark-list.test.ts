// Putting the newest page into what a page already shows (SPEC-tasks §8, T41): nothing missing,
// nothing twice, and nothing back that was just deleted.
import { describe, expect, it } from 'vitest';
import type { Remark } from '../../shared/remarks.ts';
import { withNewest, withOlder, type RemarkList } from './remark-list.ts';

/** One written at this minute. The later the minute, the newer it is. */
const at = (minute: number, more: Partial<Remark> = {}): Remark => ({
  id: `id-${String(minute).padStart(2, '0')}`,
  body: `Written at ${minute}`,
  author: 'Layla Haddad',
  mine: false,
  createdAt: new Date(Date.UTC(2026, 11, 23, 9, minute)).toISOString(),
  editedAt: null,
  ...more,
});
const list = (minutes: readonly number[], next: string | null = null): RemarkList => ({
  items: minutes.map((minute) => at(minute)),
  next,
});
const known = (shown: RemarkList) => new Set(shown.items.map(({ id }) => id));
const minutes = ({ items }: RemarkList) => items.map(({ id }) => Number(id.slice(3)));

describe('the newest page', () => {
  it('is what’s shown when there was nothing', () => {
    const page = list([3, 2], 'older');
    expect(withNewest(undefined, page, new Set())).toEqual(page);
  });

  it('brings what others wrote, before and after one’s own', () => {
    // 4 is one's own, just added. Someone else wrote 3 before it, and 5 after it.
    const shown = list([4, 2, 1]);
    expect(withNewest(shown, list([5, 4, 3, 2, 1]), known(shown))).toEqual(list([5, 4, 3, 2, 1]));
  });

  it('keeps the older ones that were loaded, and where they ended', () => {
    const shown = list([4, 3, 2, 1], 'after 1');
    expect(withNewest(shown, list([5, 4, 3], 'after 3'), known(shown))).toEqual(
      list([5, 4, 3, 2, 1], 'after 1'),
    );
  });

  it('keeps older ones that arrived while it was on its way', () => {
    const before = list([4, 3], 'after 3');
    const shown = list([4, 3, 2, 1], null);
    expect(withNewest(shown, list([5, 4], 'after 4'), known(before))).toEqual(
      list([5, 4, 3, 2, 1], null),
    );
  });

  it('starts over when too much was written in between: no gap that nobody would notice', () => {
    const shown = list([3, 2, 1], 'after 1');
    expect(withNewest(shown, list([9, 8, 7], 'after 7'), known(shown))).toEqual(
      list([9, 8, 7], 'after 7'),
    );
  });

  it('keeps one that was added while it was on its way', () => {
    const before = list([2, 1]);
    const shown = list([3, 2, 1]);
    expect(withNewest(shown, list([2, 1]), known(before))).toEqual(shown);
    // Also when that's all there is so far: the first page was still loading.
    expect(withNewest(list([3]), list([2, 1], 'after 1'), new Set())).toEqual(
      list([3, 2, 1], 'after 1'),
    );
  });

  it('drops what someone else deleted, also when it was the newest or the oldest', () => {
    const shown = list([4, 3, 2, 1]);
    expect(minutes(withNewest(shown, list([3, 1]), known(shown)))).toEqual([3, 1]);
    expect(minutes(withNewest(shown, list([4, 3]), known(shown)))).toEqual([4, 3]);
    expect(withNewest(shown, list([]), known(shown))).toEqual(list([]));
  });

  it('doesn’t bring back one that was deleted here while it was on its way', () => {
    const before = list([3, 2, 1]);
    expect(minutes(withNewest(list([3, 1]), list([3, 2, 1]), known(before)))).toEqual([3, 1]);
  });

  it('has the text as it was changed last, whichever arrived first', () => {
    const early = at(1, { body: 'First change', editedAt: '2026-12-23T10:00:00.000Z' });
    const late = at(1, { body: 'Second change', editedAt: '2026-12-23T10:05:00.000Z' });
    const of = (one: Remark): RemarkList => ({ items: [one], next: null });
    for (const [shown, page] of [
      [early, late],
      [late, early],
      [at(1), late],
      [late, at(1)],
    ] as const) {
      expect(withNewest(of(shown), of(page), new Set([shown.id])).items).toEqual([late]);
    }
  });

  it('tells two of the same moment apart by their ID, as the server does', () => {
    const [b, a] = [at(1, { id: 'b' }), at(1, { id: 'a' })];
    const shown: RemarkList = { items: [b, a], next: null };
    const page: RemarkList = { items: [at(2), b], next: 'after b' };
    expect(withNewest(shown, page, known(shown)).items).toEqual([at(2), b, a]);
  });
});

describe('an older page', () => {
  it('goes after what’s shown', () => {
    expect(withOlder(list([4, 3], 'after 3'), list([2, 1]), 'after 3')).toEqual(list([4, 3, 2, 1]));
  });

  it('is left out when what’s shown no longer ends where it begins', () => {
    const shown = list([9, 8], 'after 8');
    expect(withOlder(shown, list([2, 1]), 'after 3')).toEqual(shown);
    expect(withOlder(undefined, list([2, 1]), 'after 3')).toBeUndefined();
  });
});
