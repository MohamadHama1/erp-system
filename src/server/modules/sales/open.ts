// What customers still have to pay (SPEC-insights §3, T53, T54), with the same rule as the invoice list:
// issued, not paid and not cancelled. The amounts are incl. VAT.
import { and, count, isNotNull, lt, sum } from 'drizzle-orm';
import type { OpenAmount } from '../../../shared/insights/dashboard.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { invoices } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { cancellation, isItsCancellation, isUnpaid } from './invoices.ts';

/** Every open invoice together, and those of them whose due date has passed. */
export async function openInvoices(
  scope: CompanyScope,
  today: IsoDate,
): Promise<{ open: OpenAmount; overdue: OpenAmount }> {
  const [open, overdue] = await Promise.all(
    [isUnpaid, and(isUnpaid, lt(invoices.dueOn, today))].map(async (which) => {
      const [found] = await scope
        .select({ count: count(), amount: sum(invoices.total) })
        .from(invoices)
        .leftJoin(cancellation, isItsCancellation)
        .where(which);
      return { count: found?.count ?? 0, amount: Number(found?.amount ?? 0) };
    }),
  );
  if (open === undefined || overdue === undefined) throw new Error('Two questions, two answers');
  return { open, overdue };
}

/** The open invoices of each due date, for the reports to put into groups by age. */
export async function openByDueDate(
  scope: CompanyScope,
): Promise<({ dueOn: string } & OpenAmount)[]> {
  const days = await scope
    .select({ dueOn: invoices.dueOn, count: count(), amount: sum(invoices.total) })
    .from(invoices)
    .leftJoin(cancellation, isItsCancellation)
    // Every open invoice has a due date: this says so to the types.
    .where(and(isUnpaid, isNotNull(invoices.dueOn)))
    .groupBy(invoices.dueOn);
  return days.flatMap(({ dueOn, count, amount }) =>
    dueOn === null ? [] : [{ dueOn, count, amount: Number(amount) }],
  );
}
