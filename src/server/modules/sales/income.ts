// What came in, by month (SPEC-sales §6, SPEC-finance §8, T51), for the overview in `finance`.
// - An invoice counts on the day it was paid, also when it was cancelled later: the money did arrive.
// - What was paid back counts on the day it went, below zero, since a cancellation has every amount
//   negated.
// - Without VAT: that belongs to the tax office.
import { and, eq, isNotNull, sum } from 'drizzle-orm';
import { monthOf } from '../../db/months.ts';
import { invoices } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';

/** The income of every month that has any, in öre or cents, by `2026-12`. */
export async function incomeByMonth(scope: CompanyScope): Promise<Map<string, number>> {
  const months = await Promise.all(
    [
      { kind: 'invoice', movedOn: invoices.paidOn } as const,
      { kind: 'cancellation', movedOn: invoices.repaidOn } as const,
    ].map(({ kind, movedOn }) =>
      scope
        .select({ month: monthOf(movedOn), net: sum(invoices.net) })
        .from(invoices)
        .where(and(eq(invoices.kind, kind), isNotNull(movedOn)))
        .groupBy(monthOf(movedOn)),
    ),
  );
  const income = new Map<string, number>();
  for (const { month, net } of months.flat()) {
    income.set(month, (income.get(month) ?? 0) + Number(net));
  }
  return income;
}
