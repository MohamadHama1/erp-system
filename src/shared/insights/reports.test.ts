// How the reports are put together (SPEC-insights §5, §13, T54): the last twelve months across New Year,
// the ranking of customers with its rest and its shares, and the age groups on each side of their limits.
import { describe, expect, it } from 'vitest';
import {
  ageOf,
  customerIncome,
  incomeUntil,
  openByAge,
  shareOf,
  type CustomerSum,
} from './reports.ts';

describe('the last twelve months', () => {
  it('end with this one and cross New Year', () => {
    const income = new Map([
      ['2026-02', 1], // a month too early
      ['2026-03', 50_000],
      ['2026-12', 120_000],
      ['2027-01', -30_000], // more went back than came in
      ['2027-02', 10_000],
    ]);
    expect(incomeUntil(income, '2027-02')).toEqual({
      months: [
        { month: '2026-03', income: 50_000 },
        { month: '2026-04', income: 0 },
        { month: '2026-05', income: 0 },
        { month: '2026-06', income: 0 },
        { month: '2026-07', income: 0 },
        { month: '2026-08', income: 0 },
        { month: '2026-09', income: 0 },
        { month: '2026-10', income: 0 },
        { month: '2026-11', income: 0 },
        { month: '2026-12', income: 120_000 },
        { month: '2027-01', income: -30_000 },
        { month: '2027-02', income: 10_000 },
      ],
      total: 150_000,
    });
  });

  it('are the calendar year in December', () => {
    const { months } = incomeUntil(new Map(), '2026-12');
    expect(months).toHaveLength(12);
    expect([months[0]?.month, months.at(-1)?.month]).toEqual(['2026-01', '2026-12']);
  });
});

describe('the customers with the most income', () => {
  const customer = (name: string, income: number): CustomerSum => ({
    customer: { id: `id-${name}`, name },
    income,
  });

  it('come first, with their share, and the rest together', () => {
    const many = Array.from({ length: 12 }, (_, i) => customer(`Kund ${i + 1}`, (i + 1) * 1000));
    const { top, other, deleted, total } = customerIncome(many);
    expect(total).toBe(78_000);
    expect(top.map(({ income }) => income)).toEqual([
      12_000, 11_000, 10_000, 9000, 8000, 7000, 6000, 5000, 4000, 3000,
    ]);
    expect(top[0]).toEqual({
      id: 'id-Kund 12',
      name: 'Kund 12',
      income: 12_000,
      share: 12_000 / 78_000,
    });
    expect(other).toEqual({ income: 3000, share: 3000 / 78_000 });
    expect(deleted).toBeNull();
  });

  it('are the same ones in the same order every time, also with the same income', () => {
    const same = ['Berg', 'Adler', 'Cedergren'].map((name) => customer(name, 500));
    const names = ({ top }: ReturnType<typeof customerIncome>) => top.map(({ name }) => name);
    expect(names(customerIncome(same))).toEqual(['Adler', 'Berg', 'Cedergren']);
    expect(names(customerIncome([...same].reverse()))).toEqual(['Adler', 'Berg', 'Cedergren']);
    // Two customers can have one name.
    const twins = ['b', 'a'].map((id) => ({ customer: { id, name: 'Berg' }, income: 500 }));
    expect(customerIncome(twins).top.map(({ id }) => id)).toEqual(['a', 'b']);
  });

  it('never name a deleted one: they are together on a line of their own', () => {
    const { top, other, deleted } = customerIncome([
      customer('Adler', 1000),
      { customer: null, income: 9000 },
    ]);
    expect(top.map(({ name, share }) => [name, share])).toEqual([['Adler', 0.1]]);
    expect(other).toBeNull();
    expect(deleted).toEqual({ income: 9000, share: 0.9 });
  });

  it('leave whoever brought in nothing, or got more back, to the rest', () => {
    const { top, other, total } = customerIncome([
      customer('Adler', 1000),
      customer('Berg', 0),
      customer('Cedergren', -400),
    ]);
    expect(top.map(({ name }) => name)).toEqual(['Adler']);
    // Its share is more than the whole, because the rest is below zero.
    expect(top[0]?.share).toBe(1000 / 600);
    expect(other).toEqual({ income: -400, share: -400 / 600 });
    expect(total).toBe(600);
  });

  it('are nobody without any income', () => {
    expect(customerIncome([])).toEqual({ top: [], other: null, deleted: null, total: 0 });
  });

  it('have no share of nothing, or of less than nothing', () => {
    expect(shareOf(0, 100)).toBe(0);
    expect(shareOf(25, 100)).toBe(0.25);
    expect(shareOf(100, 0)).toBeNull();
    expect(shareOf(100, -50)).toBeNull();
    const { top, other } = customerIncome([customer('Adler', 100), customer('Berg', -300)]);
    expect([top[0]?.share, other?.share]).toEqual([null, null]);
  });
});

describe('open invoices by age', () => {
  const today = '2027-03-01';

  it('count from the day after the due date', () => {
    for (const [dueOn, group] of [
      ['2027-04-30', 'notDue'],
      ['2027-03-01', 'notDue'], // today
      ['2027-02-28', 'upTo30'], // 1 day late
      ['2027-01-30', 'upTo30'], // 30
      ['2027-01-29', 'upTo60'], // 31
      ['2026-12-31', 'upTo60'], // 60
      ['2026-12-30', 'over60'], // 61
      ['2020-01-01', 'over60'],
    ] as const) {
      expect(ageOf(dueOn, today), dueOn).toBe(group);
    }
  });

  it('are added up in four groups, also the empty ones, and altogether', () => {
    const { groups, total } = openByAge(
      [
        { dueOn: '2027-03-01', count: 2, amount: 5000 },
        { dueOn: '2027-04-15', count: 1, amount: 700 },
        { dueOn: '2027-01-29', count: 1, amount: 900 },
        { dueOn: '2026-11-01', count: 3, amount: 100 },
      ],
      today,
    );
    expect(groups).toEqual([
      { group: 'notDue', count: 3, amount: 5700 },
      { group: 'upTo30', count: 0, amount: 0 },
      { group: 'upTo60', count: 1, amount: 900 },
      { group: 'over60', count: 3, amount: 100 },
    ]);
    expect(total).toEqual({ count: 7, amount: 6700 });
  });
});
