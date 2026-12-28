// Where everything in the overview's chart goes (SPEC-finance §8, §16, T51): losses, zeros, an empty
// year, months that haven't come, and the mirrored one.
import { describe, expect, it } from 'vitest';
import { monthsOf, type OverviewMonth } from '../../../shared/finance/overview.ts';
import { roundTicks, type ChartRoom } from '../../components/chart/month-plan.ts';
import { planChart } from './overview-chart.ts';

const room: ChartRoom = { width: 660, height: 260, axis: 60, rtl: false };
const month = (number: number, income: number, expenses: number): OverviewMonth => ({
  month: `2026-${String(number).padStart(2, '0')}`,
  income,
  expenses,
  profit: income - expenses,
});
const plan = (months: OverviewMonth[], change: Partial<ChartRoom> = {}) =>
  planChart(monthsOf(2026), months, { ...room, ...change });

/** How far a bar reaches: its sides, and its ends. The corners' own points are on them. */
function reachOf(path: string | null | undefined) {
  const corners = [...(path ?? '').matchAll(/Q([\d.]+) ([\d.]+)/g)];
  const [, base] = / ([\d.]+)V/.exec(path ?? '') ?? [];
  const xs = corners.map(([, x]) => Number(x));
  const end = Number(corners[0]?.[2]);
  return {
    start: Math.min(...xs),
    width: Math.max(...xs) - Math.min(...xs),
    base: Number(base),
    end,
  };
}

describe('the marks along the side', () => {
  it('are round, include zero and reach past the highest and the lowest', () => {
    expect(roundTicks(0, 1_234_500)).toEqual([0, 500_000, 1_000_000, 1_500_000]);
    expect(roundTicks(0, 90_000)).toEqual([0, 20_000, 40_000, 60_000, 80_000, 100_000]);
    expect(roundTicks(-30_000, 70_000)).toEqual([
      -40_000, -20_000, 0, 20_000, 40_000, 60_000, 80_000,
    ]);
    expect(roundTicks(-45_000, 0)).toEqual([-50_000, -40_000, -30_000, -20_000, -10_000, 0]);
  });

  it('are whole kronor or euros, however little there is', () => {
    expect(roundTicks(0, 120)).toEqual([0, 100, 200]);
    expect(roundTicks(0, 0)).toEqual([0, 100]);
  });

  it('are never more than seven', () => {
    for (let high = 1; high < 1e12; high *= 3) {
      for (const low of [0, -high / 10, -high, -high * 7]) {
        const ticks = roundTicks(low, high);
        expect(ticks.length, `${low} to ${high}`).toBeLessThanOrEqual(7);
        expect(ticks[0]).toBeLessThanOrEqual(low);
        expect(ticks.at(-1)).toBeGreaterThanOrEqual(high);
        expect(ticks).toContain(0);
      }
    }
  });
});

describe('a year in the chart', () => {
  it('has twelve months of the same width, also those that haven’t come', () => {
    const { months } = plan([month(1, 100_000, 40_000)]);
    expect(months.map(({ x }) => x)).toEqual(Array.from({ length: 12 }, (_, i) => 60 + i * 50));
    expect(months.every(({ width }) => width === 50)).toBe(true);
    expect(months[0]).toMatchObject({ month: '2026-01', profit: { x: 85 } });
    for (const later of months.slice(1)) {
      expect(later).toMatchObject({ income: null, expenses: null, profit: null });
    }
  });

  it('starts every bar at zero, and a loss goes below it', () => {
    const { zero, months, ticks } = plan([month(1, 60_000, 80_000), month(2, -20_000, 0)]);
    const [first, second] = months;
    expect(reachOf(first?.income).base).toBe(zero);
    expect(reachOf(first?.income).end).toBeLessThan(zero);
    expect(first?.profit?.y).toBeGreaterThan(zero);
    // More went back than came in: the bar hangs below the line.
    expect(reachOf(second?.income).base).toBe(zero);
    expect(reachOf(second?.income).end).toBeGreaterThan(zero);
    // Nothing spent: no bar, instead of a line on the axis.
    expect(second?.expenses).toBeNull();
    // The higher the amount, the higher up.
    expect(ticks.map(({ y }) => y)).toEqual([...ticks.map(({ y }) => y)].sort((a, b) => b - a));
    expect(ticks.find(({ value }) => value === 0)?.y).toBe(zero);
  });

  it('keeps a small amount next to a large one visible', () => {
    const { zero, months } = plan([month(1, 100_000_000, 1)]);
    expect(zero - reachOf(months[0]?.expenses).end).toBeGreaterThanOrEqual(1);
  });

  it('joins the profits with one line, as far as the months have come', () => {
    const { line } = plan([month(1, 10_000, 0), month(2, 0, 0), month(3, 0, 5_000)]);
    expect(line.match(/[ML]/g)).toEqual(['M', 'L', 'L']);
    expect(plan([]).line).toBe('');
  });

  it('is drawn without a figure in it, too', () => {
    const { months, ticks, zero } = plan(
      monthsOf(2026).map((one) => ({ ...month(1, 0, 0), month: one })),
    );
    expect(ticks.map(({ value }) => value)).toEqual([0, 100]);
    expect(months.every(({ income, expenses }) => income === null && expenses === null)).toBe(true);
    expect(months.every(({ profit }) => profit?.y === zero)).toBe(true);
  });

  it('runs from right to left in Arabic, with its amounts on the right', () => {
    const { months } = plan([month(1, 100_000, 40_000)], { rtl: true });
    expect(months[0]).toMatchObject({ x: 550, width: 50, profit: { x: 575 } });
    expect(months[11]).toMatchObject({ x: 0 });
    // Income is still the first of the two.
    expect(reachOf(months[0]?.income).start).toBeGreaterThan(reachOf(months[0]?.expenses).start);
  });

  it('has bars no wider than 24 pixels, that fit their month on a phone', () => {
    expect(
      reachOf(plan([month(1, 5, 5)], { width: 1800 }).months[0]?.income).width,
    ).toBeLessThanOrEqual(24);
    const [phone] = plan([month(1, 5, 5)], { width: 300 }).months;
    expect(phone?.width).toBe(20);
    expect(reachOf(phone?.income).width + reachOf(phone?.expenses).width).toBeLessThan(18);
    expect(reachOf(phone?.income).width).toBeGreaterThanOrEqual(3);
  });
});
