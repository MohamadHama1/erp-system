import { describe, expect, it } from 'vitest';
import { monthsOf, overviewOf, overviewQuery } from './overview.ts';

const income = new Map([
  ['2025-11', 50_000],
  ['2026-01', 100_000],
  // More went back than came in.
  ['2026-02', -30_000],
]);
const expenses = new Map([
  ['2026-02', 20_000],
  ['2026-03', 45_000],
]);

describe('one year of the overview (§8)', () => {
  it('has the months that have come, with the profit of each and of the year', () => {
    expect(overviewOf({ income, expenses }, { year: 2026, thisMonth: '2026-04' })).toEqual({
      year: 2026,
      thisMonth: '2026-04',
      years: [2026, 2025],
      months: [
        { month: '2026-01', income: 100_000, expenses: 0, profit: 100_000 },
        { month: '2026-02', income: -30_000, expenses: 20_000, profit: -50_000 },
        { month: '2026-03', income: 0, expenses: 45_000, profit: -45_000 },
        { month: '2026-04', income: 0, expenses: 0, profit: 0 },
      ],
      total: { income: 70_000, expenses: 65_000, profit: 5_000 },
    });
  });

  it('has all twelve of an earlier year, and none of one that hasn’t come', () => {
    const earlier = overviewOf({ income, expenses }, { year: 2025, thisMonth: '2026-04' });
    expect(earlier.months.map(({ month }) => month)).toEqual(monthsOf(2025));
    expect(earlier.total).toEqual({ income: 50_000, expenses: 0, profit: 50_000 });
    const later = overviewOf({ income, expenses }, { year: 2027, thisMonth: '2026-04' });
    expect(later).toMatchObject({ months: [], total: { income: 0, expenses: 0, profit: 0 } });
  });

  it('always offers this year, and each year with figures once', () => {
    const none = { income: new Map(), expenses: new Map() };
    expect(overviewOf(none, { year: 2026, thisMonth: '2026-01' }).years).toEqual([2026]);
    const years = overviewOf(
      { income, expenses: new Map([['2023-05', 1]]) },
      { year: 2026, thisMonth: '2027-01' },
    ).years;
    expect(years).toEqual([2027, 2026, 2025, 2023]);
  });
});

describe('the year that’s asked for', () => {
  it('is four digits of this century, or left out', () => {
    expect(overviewQuery.parse({ year: '2026' })).toEqual({ year: 2026 });
    expect(overviewQuery.parse({})).toEqual({});
    for (const wrong of [{ year: '26' }, { year: '1999' }, { year: '2026a' }, { month: '1' }]) {
      expect(overviewQuery.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
  });
});
