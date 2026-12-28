// Where everything in a chart of months goes (SPEC-finance §8, T51; SPEC-insights §5, T54), worked out
// apart from drawing it: round amounts along the side, a strip for each month, and bars from the zero
// line. Amounts are whole öre or cents, places are pixels from the top left. In Arabic the months run
// the other way.
export interface ChartRoom {
  width: number;
  height: number;
  /** What the amounts along the side need. */
  axis: number;
  rtl: boolean;
}

/** A month's strip of the chart, from top to bottom. */
export interface MonthStrip {
  month: string;
  x: number;
  width: number;
}

/** What the frame around the marks needs to know. */
export interface MonthPlan {
  ticks: { value: number; y: number }[];
  months: MonthStrip[];
}

/** Room above the highest mark for the currency, and below for the months' names. */
export const chartEdges = { top: 32, bottom: 28 } as const;
const widestBar = 24;
const corner = 4;
const mostSteps = 6;

export const tidy = (value: number) => Math.round(value * 10) / 10;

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
function barPath(x: number, width: number, zero: number, end: number): string {
  const round = Math.min(corner, width / 2, Math.abs(end - zero));
  const back = end < zero ? round : -round;
  const [left, right, turn] = [tidy(x), tidy(x + width), tidy(end + back)];
  return (
    `M${left} ${tidy(zero)}V${turn}Q${left} ${tidy(end)} ${tidy(x + round)} ${tidy(end)}` +
    `H${tidy(x + width - round)}Q${right} ${tidy(end)} ${right} ${turn}V${tidy(zero)}Z`
  );
}

/** The frame for these months and amounts, and what puts marks into it. */
export function planMonths(
  months: readonly string[],
  amounts: readonly number[],
  { width, height, axis, rtl }: ChartRoom,
) {
  const values = roundTicks(Math.min(0, ...amounts), Math.max(0, ...amounts));
  const [lowest = 0, highest = 0] = [values[0], values.at(-1)];
  const floor = height - chartEdges.bottom;
  const yOf = (amount: number) =>
    tidy(floor - ((amount - lowest) / (highest - lowest)) * (floor - chartEdges.top));
  const zero = yOf(0);
  const strip = (width - axis) / months.length;
  /** From the side where reading starts to the left edge. */
  const place = (start: number, wide: number) => tidy(rtl ? width - start - wide : start);
  /** How far a month's strip starts from that side. */
  const startOf = (index: number) => axis + index * strip;

  return {
    ticks: values.map((value) => ({ value, y: yOf(value) })),
    zero,
    months: months.map((month, i): MonthStrip => ({
      month,
      x: place(startOf(i), strip),
      width: tidy(strip),
    })),
    /** How wide each of `bars` side by side can be, with `between` pixels between two of them. */
    barWidth: (bars: number, between: number) =>
      Math.min(widestBar, Math.max(3, Math.floor((strip * 0.66 - between * (bars - 1)) / bars))),
    /** The middle of a month at an amount, for a dot or a line. */
    pointAt: (index: number, amount: number) => ({
      x: place(startOf(index) + strip / 2, 0),
      y: yOf(amount),
    }),
    /**
     * A month's bar as a path, or null for nothing at all. `from` is how far it starts from the middle
     * of the month, and `inset` leaves room at its sides for an outline.
     */
    bar: (index: number, amount: number, { from, wide, inset = 0 }: Bar): string | null => {
      if (amount === 0) return null;
      const y = yOf(amount);
      // A sliver, so that a little isn't nothing.
      const end = Math.abs(y - zero) >= 1 ? y : zero - Math.sign(amount);
      const x = place(startOf(index) + strip / 2 + from, wide) + inset;
      return barPath(x, wide - 2 * inset, zero, end);
    },
  };
}

interface Bar {
  from: number;
  wide: number;
  inset?: number;
}
