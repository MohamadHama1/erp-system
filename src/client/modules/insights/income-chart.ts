// The marks of the reports' charts (SPEC-insights §5, T54), worked out apart from drawing them.
import type { MonthIncome } from '../../../shared/insights/reports.ts';
import {
  planMonths,
  type ChartRoom,
  type MonthPlan,
  type MonthStrip,
} from '../../components/chart/month-plan.ts';

export interface IncomePlan extends MonthPlan {
  zero: number;
  /** Each month's bar as a path, or null for one without income. */
  months: (MonthStrip & { bar: string | null })[];
}

/** One bar a month, in the middle of it. */
export function planIncome(months: readonly MonthIncome[], room: ChartRoom): IncomePlan {
  const {
    ticks,
    zero,
    months: strips,
    barWidth,
    bar,
  } = planMonths(
    months.map(({ month }) => month),
    months.map(({ income }) => income),
    room,
  );
  const wide = barWidth(1, 0);
  return {
    ticks,
    zero,
    months: strips.map((strip, index) => ({
      ...strip,
      bar: bar(index, months[index]?.income ?? 0, { from: -wide / 2, wide }),
    })),
  };
}

/** How long a thin bar is, in percent of the one for the largest amount. */
export function lengthOf(amount: number, largest: number): number {
  return largest > 0 ? (Math.max(0, amount) / largest) * 100 : 0;
}
