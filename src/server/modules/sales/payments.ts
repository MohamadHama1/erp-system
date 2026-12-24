// Entering when an invoice was paid (SPEC-sales §6, T45), and for a cancellation when the money went
// back. Always all of it: there are no part payments.
// - The day is one the money can have moved on, by the company's own clock.
// - It can be taken away again. The security log keeps both, and `paid_by` who entered the last one.
// - The invoice itself never changes by it, and nothing here is printed.
import { eq } from 'drizzle-orm';
import { paymentDays } from '../../../shared/sales/invoice.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { invoices } from '../../db/schema/index.ts';
import { todayAt } from '../company/today.ts';
import { after, companyWriter, type SalesSources } from './documents.ts';
import {
  cancellation,
  isItsCancellation,
  isItsOriginal,
  original,
  stateOf,
  type InvoiceProblem,
} from './invoices.ts';

/** What was paid: an invoice, or with a cancellation the money for the one it cancels. */
export type Paid = { readonly id: string; readonly kind: (typeof invoices.$inferSelect)['kind'] };

export function createPayments({ transaction }: Pick<SalesSources, 'transaction'>) {
  const write = companyWriter(transaction);

  return {
    /** Enters the day, or takes it away with null, from the version of `basedOn`. */
    enter(
      companyId: string,
      userId: string,
      id: string,
      { paidOn, basedOn, now }: { paidOn: IsoDate | null; basedOn: Date; now: Date },
    ): Promise<Paid | InvoiceProblem> {
      return write(companyId, async (scope, { country }) => {
        const [found] = await scope
          .select({
            row: invoices,
            cancellation: { id: cancellation.id },
            original: { id: original.id, paidOn: original.paidOn },
          })
          .from(invoices)
          .leftJoin(cancellation, isItsCancellation)
          .leftJoin(original, isItsOriginal)
          .where(eq(invoices.id, id));
        if (found === undefined) return 'not-found';
        const { row } = found;
        // What was paid stays as it was when it was cancelled. The rest is the cancellation's (§6).
        if (found.cancellation !== null) return 'already-cancelled';
        const state = { ...stateOf(row, found), supplyFrom: row.supplyFrom };
        const days = paymentDays(state, todayAt(country, now));
        // Nothing to pay on it, so the page that asked shows something older.
        if (days === null || row.updatedAt.getTime() !== basedOn.getTime()) {
          return 'changed-meanwhile';
        }
        if (paidOn !== null && (paidOn < days.from || paidOn > days.to)) return 'no-such-day';
        const { kind } = row;
        await scope
          .update(invoices)
          .set({
            ...(kind === 'cancellation' ? { repaidOn: paidOn } : { paidOn }),
            paidBy: paidOn === null ? null : userId,
            updatedAt: after(row, now),
          })
          .where(eq(invoices.id, id));
        return { id, kind };
      });
    },
  };
}
