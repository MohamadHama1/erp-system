// Cancelling an issued invoice (SPEC-sales §6, T45). An issued invoice never changes, so it's cancelled
// by another one: its own number from the same series, today's date, and the same lines and details with
// every amount below zero. It names the invoice it cancels, as both countries' laws ask.
// - Only an Owner, with a fresh code: the route checks both (ADM-2).
// - It covers the whole invoice, and can't be cancelled itself.
// - What was paid stays on the invoice. The cancellation is then to be repaid (payments.ts).
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { PrintedPayee } from '../../../shared/sales/printed.ts';
import { invoiceLines, invoices } from '../../db/schema/index.ts';
import { createProfileStore } from '../company/store.ts';
import { todayAt } from '../company/today.ts';
import {
  after,
  companyWriter,
  copyOf,
  keptContent,
  lineCopies,
  numberYear,
  openSeller,
  type Content,
  type SalesSources,
} from './documents.ts';
import { linesOf, type InvoiceWritten } from './invoices.ts';
import { takeNumber } from './numbers.ts';

/** Below zero, or above it for a discount. Never -0, which would be written as "−0.00". */
const minus = (amount: number) => 0 - amount;

/** The same document with every amount the other way round. Quantities aren't amounts. */
export const negated = (content: Content): Content => ({
  ...content,
  lines: content.lines.map((line) => ({
    ...line,
    unitPrice: minus(line.unitPrice),
    net: line.net === null ? null : minus(line.net),
  })),
  totals: {
    perRate: content.totals.perRate.map(({ basisPoints, net, vat }) => ({
      basisPoints,
      net: minus(net),
      vat: minus(vat),
    })),
    net: minus(content.totals.net),
    vat: minus(content.totals.vat),
    total: minus(content.totals.total),
  },
});

/** Nobody pays a cancellation, so its copy of the company's details has no accounts (DB-5). */
const noAccounts: PrintedPayee['bank'] = { bankgiro: null, plusgiro: null, iban: null, bic: null };

export function createCancellations({
  cipher,
  transaction,
}: Pick<SalesSources, 'cipher' | 'transaction'>) {
  const profiles = createProfileStore(cipher);
  const write = companyWriter(transaction);

  return {
    /** Cancels an invoice as `basedOn` showed it, and gives the cancellation. */
    cancel(
      companyId: string,
      userId: string,
      id: string,
      { basedOn, now }: { basedOn: Date; now: Date },
    ): Promise<InvoiceWritten> {
      return write(companyId, async (scope, company) => {
        const [row] = await scope.select().from(invoices).where(eq(invoices.id, id)).for('update');
        if (row === undefined) return 'not-found';
        const itsOwn = eq(invoices.cancelsInvoiceId, id);
        if (row.kind === 'cancellation' || (await scope.count(invoices, itsOwn)) > 0) {
          return 'already-cancelled';
        }
        // A draft is deleted instead. Someone may also have marked it as paid meanwhile.
        if (row.number === null || row.updatedAt.getTime() !== basedOn.getTime()) {
          return 'changed-meanwhile';
        }
        const { profile } = await profiles.read(scope, company);
        const today = todayAt(company.country, now);
        const number = await takeNumber(
          scope,
          'invoice',
          profile.invoiceNumbering,
          numberYear(today),
        );
        const content = negated(keptContent(row, await linesOf(scope, id)));
        const seller = { ...openSeller<PrintedPayee>(cipher, row), bank: noAccounts };
        const made = { id: randomUUID(), companyId };
        const { customerId, supplyFrom, supplyTo, paymentTermsDays, reference, language } = row;
        await scope.insert(invoices).values({
          id: made.id,
          kind: 'cancellation',
          cancelsInvoiceId: id,
          cancelsNumber: row.number,
          cancelsDatedOn: row.datedOn,
          customerId,
          datedOn: today,
          supplyFrom,
          supplyTo,
          paymentTermsDays,
          reference,
          language,
          ...copyOf(cipher, made, seller, content),
          keepUntil: getJurisdiction(company.country).retention.keepUntil('vouchers', today),
          createdBy: userId,
          issuedBy: userId,
          createdAt: now,
          updatedAt: now,
        });
        await scope.insert(invoiceLines).values(
          lineCopies(content).map((line, position) => ({
            id: randomUUID(),
            invoiceId: made.id,
            position,
            ...line,
          })),
        );
        // The number last: from then on, the database takes no more lines and no change.
        await scope.update(invoices).set({ number }).where(eq(invoices.id, made.id));
        // Its quote can become an invoice again (§3), and a page that's open elsewhere is behind.
        await scope
          .update(invoices)
          .set({ quoteId: null, updatedAt: after(row, now) })
          .where(eq(invoices.id, id));
        return { id: made.id };
      });
    },
  };
}
