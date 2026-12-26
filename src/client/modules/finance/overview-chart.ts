// Where everything in the overview's chart goes (SPEC-finance §8, T51), worked out apart from drawing
// it: two bars a month from the zero line, and a line for the profit, which can go below it. Amounts
// are whole öre or cents, places are pixels from the top left. In Arabic the months run the other way.
import type { OverviewMonth } from '../../../shared/finance/overview.ts';

export interface ChartRoom {
  width: number;
  height: number;
  /** What the amounts along the side need. */
  axis: number;
  rtl: boolean;
}

export interface PlannedMonth {
  month: string;
  /** Its strip of the chart, from top to bottom. */
  x: number;
  width: number;
  /** The bars as paths. None for a month without any, or one that hasn't come. */
  income: string | null;
  expenses: string | null;
  profit: { x: number; y: number } | null;
}

export interface ChartPlan {
  ticks: { value: number; y: number }[];
  zero: number;
  months: PlannedMonth[];
  /** The profits, joined. */
  line: string;
}

/** Room above the highest mark for the currency, and below for the months' names. */
export const chartEdges = { top: 32, bottom: 28 } as const;
const widestBar = 24;
const betweenBars = 2;
const corner = 4;
/** The outline of an expense's bar lies inside it. */
export const outline = 1.5;
const mostSteps = 6;

const tidy = (value: number) => Math.round(value * 10) / 10;

/** Round amounts from below the lowest to above the highest: at most seven, and zero among them. */
export function roundTicks(low: number, high: number): number[] {
  const steps = (step: number) => ({
    from: Math.floor(Math.min(low, 0) / step),
    to: Math.ceil(Math.max(high, 0) / step),
  });
  // From 1 krona or euro: 1, 2, 5, 10, 20, 50 and so on.
  for (let unit = 100; ; unit *= 10) {
    for (const step of [unit, 2 * unit, 5 * unit]) {
      const { from, to } = steps(step);
      if (to - from > mostSteps) continue;
      const last = from === to ? to + 1 : to;
      return Array.from({ length: last - from + 1 }, (_, i) => (from + i) * step);
    }
  }
}

/** A bar from the zero line, rounded at the end that says how much. */
function bar(x: number, width: number, zero: number, end: number): string {
  const round = Math.min(corner, width / 2, Math.abs(end - zero));
  const back = end < zero ? round : -round;
  const [left, right, turn] = [tidy(x), tidy(x + width), tidy(end + back)];
  return (
    `M${left} ${tidy(zero)}V${turn}Q${left} ${tidy(end)} ${tidy(x + round)} ${tidy(end)}` +
    `H${tidy(x + width - round)}Q${right} ${tidy(end)} ${right} ${turn}V${tidy(zero)}Z`
  );
}

/** `names` are the year's twelve months, and `figures` those that have come. */
export function planChart(
  names: readonly string[],
  figures: readonly OverviewMonth[],
  { width, height, axis, rtl }: ChartRoom,
): ChartPlan {
  const all = figures.flatMap(({ income, expenses, profit }) => [income, expenses, profit]);
  const amounts = roundTicks(Math.min(0, ...all), Math.max(0, ...all));
  const [lowest = 0, highest = 0] = [amounts[0], amounts.at(-1)];
  const floor = height - chartEdges.bottom;
  const yOf = (amount: number) =>
    tidy(floor - ((amount - lowest) / (highest - lowest)) * (floor - chartEdges.top));
  const zero = yOf(0);

  const strip = (width - axis) / names.length;
  const barWidth = Math.min(widestBar, Math.max(3, Math.floor((strip * 0.66 - betweenBars) / 2)));
  /** From the side where reading starts to the left edge. */
  const place = (start: number, wide: number) => tidy(rtl ? width - start - wide : start);
  const ending = (amount: number) => {
    const y = yOf(amount);
    // A sliver, so that a little isn't nothing.
    return Math.abs(y - zero) >= 1 ? y : zero - Math.sign(amount);
  };

  const months = names.map((month, index): PlannedMonth => {
    const start = axis + index * strip;
    const figure = figures.find((one) => one.month === month);
    const strips = { month, x: place(start, strip), width: tidy(strip) };
    if (figure === undefined) return { ...strips, income: null, expenses: null, profit: null };
    const firstBar = start + strip / 2 - barWidth - betweenBars / 2;
    const secondBar = firstBar + barWidth + betweenBars;
    const { income, expenses, profit } = figure;
    const inside = outline / 2;
    return {
      ...strips,
      income: income === 0 ? null : bar(place(firstBar, barWidth), barWidth, zero, ending(income)),
      expenses:
        expenses === 0
          ? null
          : bar(place(secondBar, barWidth) + inside, barWidth - outline, zero, ending(expenses)),
      profit: { x: place(start + strip / 2, 0), y: yOf(profit) },
    };
  });

  const points = months.flatMap(({ profit }) => (profit === null ? [] : [profit]));
  return {
    ticks: amounts.map((value) => ({ value, y: yOf(value) })),
    zero,
    months,
    line: points.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'}${x} ${y}`).join(''),
  };
}
