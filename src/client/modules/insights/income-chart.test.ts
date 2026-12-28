// Where the bars of the reports' chart go (SPEC-insights §5, §13, T54): one a month across New Year,
// from the zero line, below it when more went back than came in, and mirrored in Arabic. The frame
// around them is tested with the overview's chart.
import { describe, expect, it } from 'vitest';
import type { ChartRoom } from '../../components/chart/month-plan.ts';
import { incomeUntil } from '../../../shared/insights/reports.ts';
import { lengthOf, planIncome } from './income-chart.ts';

const room: ChartRoom = { width: 660, height: 260, axis: 60, rtl: false };
const { months } = incomeUntil(
  new Map([
    ['2026-02', 60_000],
    ['2026-12', 1],
    ['2027-01', -20_000],
  ]),
  '2027-01',
);
const plan = (change: Partial<ChartRoom> = {}) => planIncome(months, { ...room, ...change });

/** The left and right side of a bar, where it starts and how far it reaches. */
function reachOf(path: string | null | undefined) {
  const [, left, base, turn] = /^M([\d.]+) ([\d.]+)V([\d.]+)/.exec(path ?? '') ?? [];
  const corners = [...(path ?? '').matchAll(/Q([\d.]+) ([\d.]+)/g)];
  return {
    left: Number(left),
    right: Number(corners[1]?.[1]),
    base: Number(base),
    /** Where its straight side stops, and the rounding starts. */
    turn: Number(turn),
    end: Number(corners[0]?.[2]),
  };
}

describe('the income of twelve months as bars', () => {
  it('has a bar in the middle of each month that has any', () => {
    const { months: planned, zero } = plan();
    expect(planned.map(({ month }) => month)).toEqual(months.map(({ month }) => month));
    expect(planned.filter(({ bar }) => bar !== null).map(({ month }) => month)).toEqual([
      '2026-02',
      '2026-12',
      '2027-01',
    ]);
    const [first] = planned;
    const { left, right, base, turn, end } = reachOf(first?.bar);
    expect((left + right) / 2).toBe((first?.x ?? 0) + (first?.width ?? 0) / 2);
    expect(right - left).toBe(24);
    expect(base).toBe(zero);
    expect(end).toBeLessThan(zero);
    expect(turn).toBe(end + 4);
  });

  it('goes below zero when more went back than came in, and shows a little as a sliver', () => {
    const { months: planned, zero, ticks } = plan();
    const below = reachOf(planned.at(-1)?.bar);
    expect(below.end).toBeGreaterThan(zero);
    expect(below.turn).toBe(below.end - 4);
    expect(ticks[0]?.value).toBe(-20_000);
    expect(zero - reachOf(planned.at(-2)?.bar).end).toBe(1);
  });

  it('runs from right to left in Arabic, and stays inside a phone', () => {
    const mirrored = plan({ rtl: true }).months;
    expect([mirrored[0]?.x, mirrored.at(-1)?.x]).toEqual([550, 0]);
    const [phone] = plan({ width: 300 }).months;
    const { left, right } = reachOf(phone?.bar);
    expect(left).toBeGreaterThan(phone?.x ?? 0);
    expect(right).toBeLessThan((phone?.x ?? 0) + (phone?.width ?? 0));
  });
});

describe('the thin bar beside an amount', () => {
  it('is as long as its part of the largest, and nothing without an amount', () => {
    expect(lengthOf(50, 200)).toBe(25);
    expect(lengthOf(200, 200)).toBe(100);
    expect(lengthOf(0, 200)).toBe(0);
    expect(lengthOf(0, 0)).toBe(0);
  });
});
