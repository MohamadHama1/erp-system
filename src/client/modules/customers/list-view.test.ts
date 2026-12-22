import { describe, expect, it } from 'vitest';
import { firstView, isNarrowed, queryOf, sortChoices, sortingOf, viewOf } from './list-view.ts';

describe('the list in the address', () => {
  it('is empty for the plain list, and says only what differs from it', () => {
    expect(viewOf('')).toEqual(firstView);
    expect(queryOf(firstView)).toBe('');
    expect(queryOf({ ...firstView, tag: 'Kafé & bar', archived: true, page: 3 })).toBe(
      '?tag=Kaf%C3%A9+%26+bar&status=archived&page=3',
    );
  });

  it('reads back what it wrote', () => {
    for (const choice of sortChoices) {
      const view = { ...firstView, ...sortingOf(choice), kind: 'company', tag: 'VIP' } as const;
      expect(viewOf(queryOf(view))).toEqual(view);
    }
  });

  it('falls back to the plain list for anything it doesn’t know', () => {
    const wrong = `?kind=supplier&status=gone&sort=vat_id&direction=up&page=0&tag=${'x'.repeat(31)}`;
    expect(viewOf(wrong)).toEqual(firstView);
    for (const page of ['-1', '1.5', '10001', 'x', '']) {
      expect(viewOf(`?page=${page}`).page).toBe(1);
    }
  });

  it('never holds the search text, and never reads one', () => {
    expect(viewOf('?search=Anna+Berg')).toEqual(firstView);
    expect(isNarrowed(firstView, 'Anna')).toBe(true);
    expect(isNarrowed({ ...firstView, archived: true, sort: 'city', page: 2 }, '')).toBe(false);
    expect(isNarrowed({ ...firstView, kind: 'person' }, '')).toBe(true);
    expect(isNarrowed({ ...firstView, tag: 'VIP' }, '')).toBe(true);
  });
});
