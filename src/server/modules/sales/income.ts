// What came in (SPEC-sales §6, SPEC-finance §8, SPEC-insights §3): by month for the overview in
// `finance` (T51), and by customer for the reports in `insights` (T54), both with the same rule.
// - An invoice counts on the day it was paid, also when it was cancelled later: the money did arrive.
// - What was paid back counts on the day it went, below zero, since a cancellation has every amount
//   negated.
// - Without VAT: that belongs to the tax office.
import { and, eq, isNotNull, max, or, sum } from 'drizzle-orm';
import type { CustomerSum } from '../../../shared/insights/reports.ts';
import { monthOf } from '../../db/months.ts';
import { customers, invoices } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { inYear } from './documents.ts';

/** The day the money moved, for what a customer pays and for what they get back. */
const moves = [
  { kind: 'invoice', movedOn: invoices.paidOn },
  { kind: 'cancellation', movedOn: invoices.repaidOn },
] as const;

/** The income of every month that has any, in öre or cents, by `2026-12`. */
export async function incomeByMonth(scope: CompanyScope): Promise<Map<string, number>> {
  const months = await Promise.all(
    moves.map(({ kind, movedOn }) =>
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

/**
 * A year's income from each customer who paid or got something back in it. An invoice of a deleted
 * customer belongs to nobody any more, so all of those are one sum without a name.
 */
export async function incomeByCustomer(scope: CompanyScope, year: number): Promise<CustomerSum[]> {
  const sums = await scope
    // One customer, one name: `max` takes it without sorting by it, which takes half the time.
    .select({ id: invoices.customerId, name: max(customers.name), net: sum(invoices.net) })
    .from(invoices)
    .leftJoin(customers, eq(customers.id, invoices.customerId))
    .where(
      or(...moves.map(({ kind, movedOn }) => and(eq(invoices.kind, kind), inYear(movedOn, year)))),
    )
    .groupBy(invoices.customerId);
  return sums.map(({ id, name, net }) => ({
    customer: id === null || name === null ? null : { id, name },
    income: Number(net),
  }));
}
