// The quotes, invoices and cancellations in a customer's history (SPEC-insights §6, T55), where each one
// stands now. The same rules as on their lists decide that. Drafts aren't in it: nothing has happened
// with them yet. Only for those with `sales:read`: whoever asks checks it first.
import { and, desc, eq, isNotNull } from 'drizzle-orm';
import type { DocumentStart, HistoryEntry, Placed } from '../../../shared/insights/history.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { shownInvoiceStatus } from '../../../shared/sales/invoice.ts';
import { shownStatus } from '../../../shared/sales/quote.ts';
import { datedBefore } from '../../db/older.ts';
import { invoices, quotes } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { cancellation, isItsCancellation, isItsOriginal, original, stateOf } from './invoices.ts';

interface Asked {
  readonly start: DocumentStart;
  readonly most: number;
  readonly today: IsoDate;
}

/** What only has a day, with the moment its draft was started, which puts one day's in order. */
const placed = (
  { id, datedOn, createdAt }: { id: string; datedOn: string; createdAt: Date },
  entry: HistoryEntry,
): Placed => ({
  place: { day: datedOn as IsoDate, timed: false, at: createdAt.getTime(), id },
  entry,
});

export async function quoteEntries(
  scope: CompanyScope,
  customerId: string,
  { start, most, today }: Asked,
): Promise<Placed[]> {
  const { id, datedOn, createdAt, number, status, validUntil, total } = quotes;
  const rows = await scope
    .select({ id, datedOn, createdAt, number, status, validUntil, total })
    .from(quotes)
    .where(
      and(
        eq(quotes.customerId, customerId),
        isNotNull(number),
        datedBefore({ day: datedOn, madeAt: createdAt, id }, start),
      ),
    )
    .orderBy(desc(datedOn), desc(createdAt), desc(id))
    .limit(most);
  return rows.map((row) =>
    placed(row, {
      kind: 'quote',
      id: row.id,
      day: row.datedOn,
      number: row.number ?? '',
      status: shownStatus(row, today),
      total: row.total ?? 0,
    }),
  );
}

export async function invoiceEntries(
  scope: CompanyScope,
  customerId: string,
  { start, most, today }: Asked,
): Promise<Placed[]> {
  const { id, datedOn, createdAt, number } = invoices;
  const found = await scope
    .select({
      row: {
        id,
        datedOn,
        createdAt,
        number,
        kind: invoices.kind,
        dueOn: invoices.dueOn,
        paidOn: invoices.paidOn,
        repaidOn: invoices.repaidOn,
        cancelsNumber: invoices.cancelsNumber,
        total: invoices.total,
      },
      cancellation: { id: cancellation.id },
      original: { id: original.id, paidOn: original.paidOn },
    })
    .from(invoices)
    .leftJoin(cancellation, isItsCancellation)
    .leftJoin(original, isItsOriginal)
    .where(
      and(
        eq(invoices.customerId, customerId),
        isNotNull(number),
        datedBefore({ day: datedOn, madeAt: createdAt, id }, start),
      ),
    )
    .orderBy(desc(datedOn), desc(createdAt), desc(id))
    .limit(most);
  return found.map(({ row, ...links }) => {
    const status = shownInvoiceStatus(stateOf(row, links), today);
    const own = {
      id: row.id,
      day: row.datedOn,
      number: row.number ?? '',
      status,
      total: row.total ?? 0,
    };
    return placed(
      row,
      row.kind === 'cancellation'
        ? { kind: 'cancellation', ...own, cancels: row.cancelsNumber }
        : { kind: 'invoice', ...own, paidOn: status === 'paid' ? row.paidOn : null },
    );
  });
}
