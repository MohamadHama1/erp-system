// The marks of the overview's chart (SPEC-finance §8, T51), worked out apart from drawing them: two bars
// a month from the zero line, and a line for the profit, which can go below it.
import type { OverviewMonth } from '../../../shared/finance/overview.ts';
import {
  planMonths,
  type ChartRoom,
  type MonthPlan,
  type MonthStrip,
} from '../../components/chart/month-plan.ts';

export interface PlannedMonth extends MonthStrip {
  /** The bars as paths. None for a month without any, or one that hasn't come. */
  income: string | null;
  expenses: string | null;
  profit: { x: number; y: number } | null;
}

export interface ChartPlan extends MonthPlan {
  zero: number;
  months: PlannedMonth[];
  /** The profits, joined. */
  line: string;
}

const betweenBars = 2;
/** The outline of an expense's bar lies inside it. */
export const outline = 1.5;

/** `names` are the year's twelve months, and `figures` those that have come. */
export function planChart(
  names: readonly string[],
  figures: readonly OverviewMonth[],
  room: ChartRoom,
): ChartPlan {
  const all = figures.flatMap(({ income, expenses, profit }) => [income, expenses, profit]);
  const { ticks, zero, months: strips, barWidth, pointAt, bar } = planMonths(names, all, room);
  const wide = barWidth(2, betweenBars);
  const [first, second] = [-wide - betweenBars / 2, betweenBars / 2];

  const months = strips.map((strip, index): PlannedMonth => {
    const figure = figures.find((one) => one.month === strip.month);
    if (figure === undefined) return { ...strip, income: null, expenses: null, profit: null };
    return {
      ...strip,
      income: bar(index, figure.income, { from: first, wide }),
      expenses: bar(index, figure.expenses, { from: second, wide, inset: outline / 2 }),
      profit: pointAt(index, figure.profit),
    };
  });

  const points = months.flatMap(({ profit }) => (profit === null ? [] : [profit]));
  return {
    ticks,
    zero,
    months,
    line: points.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'}${x} ${y}`).join(''),
  };
}
