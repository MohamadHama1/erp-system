// The reports (SPEC-insights §5, T54): what their answer looks like, and how it's put together from the
// sums the database made, in whole öre or cents. A deleted customer has no name here (GDPR Art. 17).
import { addDays } from '../days.ts';
import type { IsoDate } from '../jurisdiction/types.ts';
import type { OpenAmount } from './dashboard.ts';

const monthCount = 12;
/** The most customers it names. */
export const topCustomerCount = 10;

/** How late an open invoice is, from its due date. */
export type AgeGroup = 'notDue' | 'upTo30' | 'upTo60' | 'over60';
const ageGroups = ['notDue', 'upTo30', 'upTo60', 'over60'] as const satisfies readonly AgeGroup[];

export interface MonthIncome {
  /** `2026-12`. */
  readonly month: string;
  readonly income: number;
}

/** What came in, without VAT, and its part of the year's income: none when that isn't above zero. */
export interface IncomeShare {
  readonly income: number;
  readonly share: number | null;
}

export interface TopCustomer extends IncomeShare {
  readonly id: string;
  readonly name: string;
}

export interface Reports {
  /** The month it is at the company. Its income isn't complete yet. */
  readonly thisMonth: string;
  /** The last twelve months, this one last. */
  readonly income: { readonly months: readonly MonthIncome[]; readonly total: number };
  /** This year's income by who paid it. */
  readonly customers: {
    readonly top: readonly TopCustomer[];
    /** Everyone else together, or null when there's nobody else. */
    readonly other: IncomeShare | null;
    /** The deleted ones together, or null without any. */
    readonly deleted: IncomeShare | null;
    readonly total: number;
  };
  /** What customers still have to pay, incl. VAT. */
  readonly openInvoices: {
    readonly groups: readonly ({ readonly group: AgeGroup } & OpenAmount)[];
    readonly total: OpenAmount;
  };
}

const sumOf = (rows: readonly { readonly income: number }[]) =>
  rows.reduce((sum, { income }) => sum + income, 0);

/** The twelve months that end with `last`, out of every month that has income. */
export function incomeUntil(byMonth: ReadonlyMap<string, number>, last: string): Reports['income'] {
  const [year = 0, month = 0] = last.split('-').map(Number);
  const months = Array.from({ length: monthCount }, (_, i): MonthIncome => {
    const at = new Date(Date.UTC(year, month - monthCount + i)).toISOString().slice(0, 7);
    return { month: at, income: byMonth.get(at) ?? 0 };
  });
  return { months, total: sumOf(months) };
}

export function shareOf(part: number, total: number): number | null {
  return total > 0 ? part / total : null;
}

/** One customer's income, or that of all the deleted ones, who aren't anyone any more. */
export interface CustomerSum {
  readonly customer: { readonly id: string; readonly name: string } | null;
  readonly income: number;
}

const inOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Who brought in the most, and the others. Whoever brought in nothing, or got more back than they paid
 * this year, is one of the others.
 */
export function customerIncome(sums: readonly CustomerSum[]): Reports['customers'] {
  const total = sumOf(sums);
  const named = sums.flatMap(({ customer, income }) =>
    customer === null ? [] : [{ ...customer, income, share: shareOf(income, total) }],
  );
  const top = named
    .filter(({ income }) => income > 0)
    .sort((a, b) => b.income - a.income || inOrder(a.name, b.name) || inOrder(a.id, b.id))
    .slice(0, topCustomerCount);
  const together = (rows: readonly { readonly income: number }[]): IncomeShare | null =>
    rows.length === 0 ? null : { income: sumOf(rows), share: shareOf(sumOf(rows), total) };
  return {
    top,
    other: together(named.filter((one) => !top.includes(one))),
    deleted: together(sums.filter(({ customer }) => customer === null)),
    total,
  };
}

/** An invoice is late from the day after its due date. */
export function ageOf(dueOn: string, today: IsoDate): AgeGroup {
  if (dueOn >= today) return 'notDue';
  if (dueOn >= addDays(today, -30)) return 'upTo30';
  return dueOn >= addDays(today, -60) ? 'upTo60' : 'over60';
}

/** The open invoices of each due date, put into the four groups. */
export function openByAge(
  due: readonly ({ readonly dueOn: string } & OpenAmount)[],
  today: IsoDate,
): Reports['openInvoices'] {
  const together = (rows: readonly OpenAmount[]): OpenAmount => ({
    count: rows.reduce((sum, { count }) => sum + count, 0),
    amount: rows.reduce((sum, { amount }) => sum + amount, 0),
  });
  return {
    groups: ageGroups.map((group) => ({
      group,
      ...together(due.filter(({ dueOn }) => ageOf(dueOn, today) === group)),
    })),
    total: together(due),
  };
}
