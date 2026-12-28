// What customers still have to pay (SPEC-insights §3, T53), with the same rule as the invoice list:
// issued, not paid and not cancelled. The amounts are incl. VAT.
import { and, count, lt, sum } from 'drizzle-orm';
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
