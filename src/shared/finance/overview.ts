// The monthly overview (SPEC-finance §8, T51): what a company earned and spent in each month of a year,
// by the day the money moved, in whole öre or cents without VAT. The server adds everything up. The
// answer has the sums and nothing about the invoices or expenses behind them.
import { z } from 'zod';

/** Which year, and this one when it isn't given. */
export const overviewQuery = z
  .object({
    year: z
      .string()
      .regex(/^20\d{2}$/)
      .transform(Number)
      .optional(),
  })
  .strict();

export interface Figures {
  /** Invoices paid, less what was paid back. Below zero when more went back than came in. */
  income: number;
  /** Approved expenses, less the VAT that can be deducted. */
  expenses: number;
  profit: number;
}

export interface OverviewMonth extends Figures {
  /** `2026-12`. */
  month: string;
}

export interface Overview {
  year: number;
  /** The month it is at the company: its figures aren't complete yet. */
  thisMonth: string;
  /** This year, and the earlier ones that have figures. The newest first. */
  years: number[];
  /** The year's months that have come, from January on. */
  months: OverviewMonth[];
  /** All of them together. */
  total: Figures;
  /** The year's expenses that nobody has decided about yet. They aren't in the figures. */
  waiting: number;
}

/** The months of a year, `2026-01` to `2026-12`. */
export const monthsOf = (year: number): string[] =>
  Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);

/** What's in the figures: `income` and `expenses` by month, over every year there is. */
export type ByMonth = ReadonlyMap<string, number>;

/** One year out of them. */
export function overviewOf(
  { income, expenses }: { income: ByMonth; expenses: ByMonth },
  { year, thisMonth }: { year: number; thisMonth: string },
): Omit<Overview, 'waiting'> {
  const thisYear = Number(thisMonth.slice(0, 4));
  const withFigures = [...income.keys(), ...expenses.keys()].map((month) =>
    Number(month.slice(0, 4)),
  );
  const months = monthsOf(year)
    .filter((month) => month <= thisMonth)
    .map((month): OverviewMonth => {
      const earned = income.get(month) ?? 0;
      const spent = expenses.get(month) ?? 0;
      return { month, income: earned, expenses: spent, profit: earned - spent };
    });
  const all = (figure: keyof Figures) => months.reduce((sum, month) => sum + month[figure], 0);
  return {
    year,
    thisMonth,
    years: [...new Set([thisYear, ...withFigures])].sort((a, b) => b - a),
    months,
    total: { income: all('income'), expenses: all('expenses'), profit: all('profit') },
  };
}
