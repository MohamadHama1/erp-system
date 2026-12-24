// Reading, writing and issuing invoices (SPEC-sales §5, §7, §8, §10, T43), always through the company
// scope (TEN-1). Only Owners and Managers reach them, and they reach them all.
// - A draft holds what someone typed. Its totals and what it would print are worked out each time
//   it's shown, at the VAT rates of its last day of supply.
// - Issuing gives it its number and copies all of that. From then on it's shown from the copy, and
//   the database refuses to change it (migration 0022).
// - Every write locks the company's row first, as quotes do, so the numbers have no gaps and a quote
//   becomes one invoice.
// - Where an issued one stands comes from its dates and from its links (§6): payments.ts enters the
//   dates, and cancel.ts makes the invoice that cancels another.
import { createHash, randomUUID } from 'node:crypto';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  max,
  min,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { CompanyProfile } from '../../../shared/company/profile.ts';
import { missingForInvoicing } from '../../../shared/company/ready.ts';
import { addDays } from '../../../shared/days.ts';
import { can } from '../../../shared/identity/permissions.ts';
import { inForce } from '../../../shared/jurisdiction/dated.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { documentPageSize } from '../../../shared/sales/document.ts';
import {
  confirmationFor,
  eInvoiceNoticeFor,
  invoiceGaps,
  paymentDays,
  rateChangeIn,
  ratesDay,
  shownInvoiceStatus,
  type Invoice,
  type InvoiceConfirmation,
  type InvoiceContext,
  type InvoiceDetails,
  type InvoicePage,
  type InvoiceReview,
  type InvoiceSearch,
  type InvoiceState,
  type ShownInvoiceStatus,
} from '../../../shared/sales/invoice.ts';
import { totalsOf, type LineDetails } from '../../../shared/sales/lines.ts';
import { unprintable } from '../../../shared/sales/printable.ts';
import { printedPayee, type PrintedPayee } from '../../../shared/sales/printed.ts';
import { customers, invoiceLines, invoices, quotes } from '../../db/schema/index.ts';
import { contains } from '../../db/search.ts';
import { createProfileStore } from '../company/store.ts';
import { todayAt } from '../company/today.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Resolved, Resolver } from '../notifications/resolve.ts';
import {
  after,
  companyWriter,
  copyOf,
  customerLink,
  detailsOf,
  draftContent,
  inYear,
  keptCancels,
  keptContent,
  lineCopies,
  namesOf,
  numberYear,
  openSeller,
  refusedDetails,
  yearSpan,
  type CustomerRow,
  type SalesSources,
  type Seller,
} from './documents.ts';
import { takeNumber } from './numbers.ts';
import { linesOf as linesOfQuote } from './quotes.ts';

type Row = typeof invoices.$inferSelect;
type LineRow = typeof invoiceLines.$inferSelect;

export type InvoiceProblem =
  | 'not-found'
  | 'already-issued'
  | 'changed-meanwhile'
  | 'no-such-customer'
  | 'no-such-rate'
  | 'already-invoiced'
  /** The buyer or the law asks for a yes that didn't come with the request (§5, §10). */
  | 'confirmation-needed'
  /** It has a cancellation, or is one: neither can be cancelled, paid or copied like an invoice. */
  | 'already-cancelled'
  /** A payment on a day it can't have arrived. */
  | 'no-such-day'
  /** What's missing before it can be issued, or can't be printed. */
  | Pick<Invoice, 'missing' | 'unprintable'>;

export type InvoiceWritten = { readonly id: string } | InvoiceProblem;

interface Basis {
  readonly profile: CompanyProfile;
  readonly context: InvoiceContext;
}

/** A draft, and all that decides what it would print. */
interface Draft {
  readonly row: Row;
  readonly lines: readonly LineDetails[];
  readonly customer: CustomerRow | null;
}

const isIssued = isNotNull(invoices.number);

/** An invoice's cancellation, and the invoice a cancellation cancels: the same table, once more. */
export const cancellation = alias(invoices, 'cancellation');
export const original = alias(invoices, 'original');
export const isItsCancellation = eq(cancellation.cancelsInvoiceId, invoices.id);
export const isItsOriginal = eq(original.id, invoices.cancelsInvoiceId);
/** Issued, and neither cancelled nor a cancellation. */
const isLive = and(isIssued, eq(invoices.kind, 'invoice'), isNull(cancellation.id));
/** Money that should still come. Only an issued invoice has a due date, and a cancellation has none. */
export const isUnpaid = and(isLive, isNull(invoices.paidOn));

/** What decides where an invoice stands: its own dates, and those of the one it's linked to. */
export const stateOf = (
  row: Pick<Row, 'kind' | 'number' | 'datedOn' | 'dueOn' | 'paidOn' | 'repaidOn'>,
  links: { cancellation: { id: string } | null; original: { paidOn: string | null } | null },
): InvoiceState => ({
  issuedOn: row.number === null ? null : row.datedOn,
  dueOn: row.dueOn,
  paidOn: row.kind === 'cancellation' ? row.repaidOn : row.paidOn,
  cancelled: links.cancellation !== null,
  // Once the invoice's own time is over, nobody asks any more whether it was paid.
  cancels: row.kind === 'cancellation' ? { paidOn: links.original?.paidOn ?? null } : null,
});

/** Every rate the country has ever had: which ones fit depends on the day of supply. */
const rateIds = (country: Seller['country']) =>
  getJurisdiction(country).vat.rateTable.map((entry) => entry.value.id);

/** The first and the last day of supply, as the shared rules read them. */
const supplyOf = ({ supplyFrom, supplyTo }: Pick<Row, 'supplyFrom' | 'supplyTo'>) => ({
  supplyFrom: supplyFrom as IsoDate | null,
  supplyTo: supplyTo as IsoDate | null,
});

/** The VAT of a draft, at the rates of its last day of supply. */
const vatOf = (row: Pick<Row, 'supplyFrom' | 'supplyTo'>, context: InvoiceContext) => ({
  country: context.country,
  smallBusinessExempt: context.smallBusinessExempt,
  on: ratesDay(supplyOf(row), context),
});

/** A draft as it would be printed, with what's missing before it can be issued. */
function draftView({ row, lines, customer }: Draft, { profile, context }: Basis) {
  const draft = {
    ...supplyOf(row),
    lines,
    customer: customer === null ? null : { ...customer, archived: customer.archivedAt !== null },
  };
  const printed = {
    ...draftContent(lines, customer, row.language, { profile, context: vatOf(row, context) }),
    seller: printedPayee(context.country, profile),
  };
  return {
    ...printed,
    missing: {
      invoice: invoiceGaps(draft, context),
      company: missingForInvoicing(context.country, profile),
    } satisfies Invoice['missing'],
    unprintable: unprintable({ ...printed, reference: row.reference, text: row.text }),
    rateChangesOn: rateChangeIn(draft, context) ?? null,
  };
}

/**
 * A fingerprint of all a draft would print. The review hands it out and issuing compares it, so what
 * goes out is what the person saw: the bank account and the buyer's address too, which are changed
 * on other pages.
 */
const fingerprintOf = ({
  seller,
  buyer,
  lines,
  notes,
  smallBusinessExempt,
  totals,
}: ReturnType<typeof draftView> | Invoice): string =>
  createHash('sha256')
    .update(JSON.stringify([seller, buyer, lines, notes, smallBusinessExempt, totals]))
    .digest('hex');

/** What a draft's sale is, as the rules about buyers abroad and e-invoices ask for it (§5, §10). */
function saleOf({ row, lines, customer }: Draft, context: InvoiceContext, total: number) {
  if (customer === null) return undefined;
  return {
    country: context.country,
    issuedOn: context.today,
    suppliedOn: ratesDay(supplyOf(row), context),
    total,
    smallBusinessExempt: context.smallBusinessExempt,
    whollyExempt: lines.length > 0 && lines.every((line) => line.vatRate === 'exempt'),
    buyer: { business: customer.kind === 'company', country: customer.country },
  };
}

export const linesOf = (scope: CompanyScope, invoiceId: string): Promise<LineRow[]> =>
  scope
    .select()
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, invoiceId))
    .orderBy(asc(invoiceLines.position));

export function createInvoices({ cipher, names, transaction }: SalesSources) {
  const profiles = createProfileStore(cipher);
  const write = companyWriter(transaction);

  async function basisOf(scope: CompanyScope, seller: Seller, now: Date): Promise<Basis> {
    const { profile } = await profiles.read(scope, seller);
    const { country } = seller;
    const { smallBusinessExempt } = profile;
    return { profile, context: { country, smallBusinessExempt, today: todayAt(country, now) } };
  }

  /** An issued invoice, from the copy it keeps. */
  const issuedView = (row: Row, lines: readonly LineRow[]) => ({
    ...keptContent(row, lines),
    seller: openSeller<PrintedPayee>(cipher, row),
    missing: { invoice: [], company: [] },
    unprintable: [],
    rateChangesOn: null,
  });

  /** An invoice as its page shows it, and for a draft what the review asks besides. */
  async function read(scope: CompanyScope, seller: Seller, id: string, now: Date) {
    const [found] = await scope
      .select({
        row: invoices,
        customer: customers,
        quote: { id: quotes.id, number: quotes.number },
        cancellation: { id: cancellation.id, number: cancellation.number },
        original: { id: original.id, paidOn: original.paidOn },
      })
      .from(invoices)
      .leftJoin(customers, eq(customers.id, invoices.customerId))
      .leftJoin(quotes, eq(quotes.id, invoices.quoteId))
      .leftJoin(cancellation, isItsCancellation)
      .leftJoin(original, isItsOriginal)
      .where(eq(invoices.id, id));
    if (found === undefined) return undefined;
    const { row, customer, quote } = found;
    // One after the other: many people at once then don't fill the queue for a connection.
    const basis = await basisOf(scope, seller, now);
    const lines = await linesOf(scope, id);
    const nameOf = await namesOf(names, scope, [row.createdBy, row.issuedBy, row.paidBy]);
    const draft: Draft = { row, customer, lines: lines.map(detailsOf) };
    const issuedOn = row.number === null ? null : (row.datedOn as IsoDate);
    const { today } = basis.context;
    const state = stateOf(row, found);
    const cancels = keptCancels(row);
    const invoice: Invoice = {
      id,
      status: shownInvoiceStatus(state, today),
      number: row.number,
      customer: customerLink(customer),
      quote,
      ...supplyOf(row),
      paymentTermsDays: row.paymentTermsDays,
      reference: row.reference,
      text: row.text,
      language: row.language,
      issuedOn,
      dueOn: row.dueOn as IsoDate | null,
      cancels: cancels && { id: row.cancelsInvoiceId, ...cancels },
      cancelledBy: found.cancellation,
      paidOn: state.paidOn as IsoDate | null,
      paymentDays: paymentDays({ ...state, supplyFrom: row.supplyFrom }, today),
      ...(issuedOn === null ? draftView(draft, basis) : issuedView(row, lines)),
      confirmed: row.confirmed,
      createdBy: nameOf(row.createdBy),
      issuedBy: nameOf(row.issuedBy),
      paidBy: nameOf(row.paidBy),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
    return { invoice, draft, context: basis.context };
  }

  /**
   * This year's invoices with a draft that comes to `net`, when an exempt company passes its limit
   * with them (§5). They count by the day they were issued: the app knows no better, and says so. A
   * cancelled one doesn't count, whichever year it was cancelled in.
   */
  async function overLimit(
    scope: CompanyScope,
    { country, smallBusinessExempt, today }: InvoiceContext,
    net: number,
  ): Promise<InvoiceReview['overLimit']> {
    if (!smallBusinessExempt) return null;
    const [exemption] = inForce(getJurisdiction(country).vat.smallBusinessExemption, today);
    if (exemption === undefined) return null;
    const [issued] = await scope
      .select({ net: sql`coalesce(sum(${invoices.net}), 0)`.mapWith(Number) })
      .from(invoices)
      .leftJoin(cancellation, isItsCancellation)
      .where(and(isLive, inYear(invoices.datedOn, numberYear(today))));
    const limit = exemption.value.currentYearLimit;
    const invoiced = (issued?.net ?? 0) + net;
    return invoiced > limit ? { limit, invoiced } : null;
  }

  /** The invoice's row, locked until the transaction ends. */
  async function locked(scope: CompanyScope, id: string): Promise<Row | undefined> {
    const [row] = await scope.select().from(invoices).where(eq(invoices.id, id)).for('update');
    return row;
  }

  /** Writes an invoice's lines in place of the ones it had. */
  async function writeLines(
    scope: CompanyScope,
    invoiceId: string,
    lines: readonly (LineDetails & { basisPoints?: number; net?: number })[],
  ): Promise<void> {
    // By their own IDs, for the same reason as a quote's.
    const had = await scope
      .select({ id: invoiceLines.id })
      .from(invoiceLines)
      .where(eq(invoiceLines.invoiceId, invoiceId));
    if (had.length > 0) {
      const ids = had.map((line) => line.id);
      await scope.delete(invoiceLines).where(inArray(invoiceLines.id, ids));
    }
    if (lines.length === 0) return;
    await scope
      .insert(invoiceLines)
      .values(lines.map((line, position) => ({ id: randomUUID(), invoiceId, position, ...line })));
  }

  /** Adds a draft in the name of whoever is signed in, from `quoteId` when a quote became it. */
  async function addDraft(
    scope: CompanyScope,
    { lines, ...details }: InvoiceDetails,
    from: { userId: string; today: IsoDate; now: Date; quoteId?: string },
  ): Promise<{ id: string }> {
    const id = randomUUID();
    await scope.insert(invoices).values({
      id,
      ...details,
      quoteId: from.quoteId ?? null,
      datedOn: from.today,
      createdBy: from.userId,
      createdAt: from.now,
      updatedAt: from.now,
    });
    await writeLines(scope, id, lines);
    return { id };
  }

  return {
    one: async (scope: CompanyScope, seller: Seller, id: string, now: Date) =>
      (await read(scope, seller, id, now))?.invoice,

    /** What the review page shows before a draft goes out (§5, §10). */
    async review(
      scope: CompanyScope,
      seller: Seller,
      id: string,
      now: Date,
    ): Promise<InvoiceReview | 'not-found' | 'already-issued'> {
      const found = await read(scope, seller, id, now);
      if (found === undefined) return 'not-found';
      const { invoice, draft, context } = found;
      if (invoice.number !== null) return 'already-issued';
      const { today } = context;
      const sale = saleOf(draft, context, invoice.totals?.total ?? 0);
      return {
        invoice,
        today,
        dueOn: addDays(today, invoice.paymentTermsDays),
        printed: fingerprintOf(invoice),
        confirm: sale === undefined ? null : confirmationFor(sale),
        eInvoice: (sale && eInvoiceNoticeFor(sale)) ?? null,
        overLimit: await overLimit(scope, context, invoice.totals?.net ?? 0),
      };
    },

    /** One page of the invoices that match, the newest first, and how many do in all. */
    async search(
      scope: CompanyScope,
      seller: Seller,
      { search, status, customerId, year, page }: InvoiceSearch,
      now: Date,
    ): Promise<InvoicePage> {
      const today = todayAt(seller.country, now);
      // As it's shown: the name an issued invoice prints, or a draft's customer by their name now.
      const customerName = sql<string | null>`coalesce(${invoices.buyerName}, ${customers.name})`;
      const isToRepay = and(isNotNull(original.paidOn), isNull(invoices.repaidOn));
      // The same as `shownInvoiceStatus`, for the database.
      const inStatus: Record<ShownInvoiceStatus, SQL | undefined> = {
        draft: isNull(invoices.number),
        open: and(isUnpaid, gte(invoices.dueOn, today)),
        overdue: and(isUnpaid, lt(invoices.dueOn, today)),
        paid: and(isLive, isNotNull(invoices.paidOn)),
        cancelled: isNotNull(cancellation.id),
        'to-repay': isToRepay,
        cancellation: and(
          eq(invoices.kind, 'cancellation'),
          or(isNull(original.paidOn), isNotNull(invoices.repaidOn)),
        ),
      };
      const where = and(
        status === null ? undefined : inStatus[status],
        customerId === null ? undefined : eq(invoices.customerId, customerId),
        inYear(invoices.datedOn, year),
        search === ''
          ? undefined
          : or(
              contains(invoices.number, search),
              contains(customerName, search),
              contains(invoices.reference, search),
            ),
      );
      const [rows, [all], [span], [customer]] = await Promise.all([
        scope
          .select({
            id: invoices.id,
            kind: invoices.kind,
            number: invoices.number,
            customerName,
            reference: invoices.reference,
            datedOn: invoices.datedOn,
            dueOn: invoices.dueOn,
            total: invoices.total,
            supplyFrom: invoices.supplyFrom,
            supplyTo: invoices.supplyTo,
            paidOn: invoices.paidOn,
            repaidOn: invoices.repaidOn,
            cancellation: { id: cancellation.id },
            original: { id: original.id, paidOn: original.paidOn },
          })
          .from(invoices)
          .leftJoin(customers, eq(customers.id, invoices.customerId))
          .leftJoin(cancellation, isItsCancellation)
          .leftJoin(original, isItsOriginal)
          .where(where)
          // The ID last keeps pages from overlapping.
          .orderBy(desc(invoices.datedOn), desc(invoices.createdAt), asc(invoices.id))
          .limit(documentPageSize)
          .offset((page - 1) * documentPageSize),
        scope
          .select({ total: count() })
          .from(invoices)
          .leftJoin(customers, eq(customers.id, invoices.customerId))
          .leftJoin(cancellation, isItsCancellation)
          .leftJoin(original, isItsOriginal)
          .where(where),
        scope.select({ from: min(invoices.datedOn), to: max(invoices.datedOn) }).from(invoices),
        customerId === null
          ? Promise.resolve([])
          : scope
              .select({ id: customers.id, name: customers.name })
              .from(customers)
              .where(eq(customers.id, customerId)),
      ]);

      // Only an issued invoice has a total of its own: a draft's is what it comes to today.
      const drafts = rows.filter((row) => row.number === null);
      const draftTotals = new Map<string, number | null>();
      if (drafts.length > 0) {
        const ids = drafts.map((row) => row.id);
        const [{ context }, lines] = await Promise.all([
          basisOf(scope, seller, now),
          scope.select().from(invoiceLines).where(inArray(invoiceLines.invoiceId, ids)),
        ]);
        for (const row of drafts) {
          const theirs = lines.filter((line) => line.invoiceId === row.id).map(detailsOf);
          draftTotals.set(row.id, totalsOf(theirs, vatOf(row, context))?.total ?? null);
        }
      }

      return {
        items: rows.map((row) => ({
          id: row.id,
          number: row.number,
          status: shownInvoiceStatus(stateOf(row, row), today),
          customerName: row.customerName,
          reference: row.reference,
          datedOn: row.datedOn,
          dueOn: row.dueOn,
          total: draftTotals.get(row.id) ?? row.total,
        })),
        total: all?.total ?? 0,
        page,
        years: yearSpan(span),
        customer: customer ?? null,
      };
    },

    create(
      companyId: string,
      userId: string,
      details: InvoiceDetails,
      now: Date,
    ): Promise<InvoiceWritten> {
      return write(companyId, async (scope, { country }) => {
        const problem = await refusedDetails(scope, details, rateIds(country));
        const today = todayAt(country, now);
        return problem ?? addDraft(scope, details, { userId, today, now });
      });
    },

    /** Saves a change to a draft that started from the version of `basedOn`. */
    save(
      companyId: string,
      id: string,
      { lines, ...details }: InvoiceDetails,
      { basedOn, now }: { basedOn: Date; now: Date },
    ): Promise<InvoiceWritten> {
      return write(companyId, async (scope, { country }) => {
        const row = await locked(scope, id);
        if (row === undefined) return 'not-found';
        if (row.number !== null) return 'already-issued';
        if (row.updatedAt.getTime() !== basedOn.getTime()) return 'changed-meanwhile';
        const problem = await refusedDetails(scope, { lines, ...details }, rateIds(country), row);
        if (problem !== undefined) return problem;
        await scope
          .update(invoices)
          .set({ ...details, updatedAt: after(row, now) })
          .where(eq(invoices.id, id));
        await writeLines(scope, id, lines);
        return { id };
      });
    },

    /** Deletes a draft, which frees the quote it came from. An issued invoice stays. */
    remove(companyId: string, id: string): Promise<InvoiceWritten> {
      return write(companyId, async (scope) => {
        const row = await locked(scope, id);
        if (row === undefined) return 'not-found';
        if (row.number !== null) return 'already-issued';
        await scope.delete(invoices).where(eq(invoices.id, id));
        return { id };
      });
    },

    /**
     * Issues a draft (§5): gives it its number and today's date, keeps a copy of all it prints, and
     * locks it. Nothing happens when the version, what it prints or what there was to confirm isn't
     * what the person saw.
     */
    issue(
      companyId: string,
      userId: string,
      id: string,
      seen: { basedOn: Date; printed: string; confirmed: InvoiceConfirmation | null; now: Date },
    ): Promise<InvoiceWritten> {
      return write(companyId, async (scope, seller) => {
        const row = await locked(scope, id);
        if (row === undefined) return 'not-found';
        if (row.number !== null) return 'already-issued';
        if (row.updatedAt.getTime() !== seen.basedOn.getTime()) return 'changed-meanwhile';
        const basis = await basisOf(scope, seller, seen.now);
        const { context, profile } = basis;
        const [customer] =
          row.customerId === null
            ? []
            : await scope.select().from(customers).where(eq(customers.id, row.customerId));
        const lines = (await linesOf(scope, id)).map(detailsOf);
        const draft: Draft = { row, lines, customer: customer ?? null };
        const view = draftView(draft, basis);
        const { missing, unprintable, buyer, totals } = view;
        const notReady = { missing, unprintable };
        if ([missing.invoice, missing.company, unprintable].some((of) => of.length > 0)) {
          return notReady;
        }
        const sale = saleOf(draft, context, totals?.total ?? 0);
        // The gaps above cover all three: this only tells the types so.
        if (buyer === null || totals === null || sale === undefined) return notReady;
        // The company, the customer or a rate changed since the review was opened.
        if (fingerprintOf(view) !== seen.printed) return 'changed-meanwhile';
        const needed = confirmationFor(sale);
        if (needed !== null && needed !== seen.confirmed) return 'confirmation-needed';

        const { today } = context;
        const number = await takeNumber(
          scope,
          'invoice',
          profile.invoiceNumbering,
          numberYear(today),
        );
        const content = { ...view, buyer, totals };
        // The lines first: once it has a number, the database takes no more of them.
        await writeLines(scope, id, lineCopies(content));
        await scope
          .update(invoices)
          .set({
            datedOn: today,
            dueOn: addDays(today, row.paymentTermsDays),
            number,
            ...copyOf(cipher, row, view.seller, content),
            confirmed: needed,
            keepUntil: getJurisdiction(context.country).retention.keepUntil('vouchers', today),
            issuedBy: userId,
            updatedAt: after(row, seen.now),
          })
          .where(eq(invoices.id, id));
        return { id };
      });
    },

    /**
     * A new draft with the same customer, lines and texts, for a delivery of its own. Only from a
     * cancelled invoice it keeps the days of supply too: that one's draft is for the same delivery.
     */
    copy(companyId: string, userId: string, id: string, now: Date): Promise<InvoiceWritten> {
      return write(companyId, async (scope, { country }) => {
        const [found] = await scope
          .select({ row: invoices, cancellation: { id: cancellation.id } })
          .from(invoices)
          .leftJoin(cancellation, isItsCancellation)
          .where(eq(invoices.id, id));
        if (found === undefined) return 'not-found';
        const { row } = found;
        // Its lines are below zero: the invoice it cancels is the one to start from.
        if (row.kind === 'cancellation') return 'already-cancelled';
        const { customerId, reference, text, language, paymentTermsDays } = row;
        const lines = (await linesOf(scope, id)).map(detailsOf);
        const details = { customerId, reference, text, language, paymentTermsDays, lines };
        const supply =
          found.cancellation === null ? { supplyFrom: null, supplyTo: null } : supplyOf(row);
        return addDraft(
          scope,
          { ...details, ...supply },
          { userId, today: todayAt(country, now), now },
        );
      });
    },

    /**
     * An invoice draft from an accepted quote (§3), with its customer, lines and texts, and the
     * company's own payment terms. A quote has one invoice at a time.
     */
    fromQuote(
      companyId: string,
      userId: string,
      quoteId: string,
      now: Date,
    ): Promise<InvoiceWritten> {
      return write(companyId, async (scope, seller) => {
        const [quote] = await scope
          .select()
          .from(quotes)
          .where(eq(quotes.id, quoteId))
          .for('update');
        if (quote === undefined) return 'not-found';
        if (quote.status !== 'accepted') return 'changed-meanwhile';
        if ((await scope.count(invoices, eq(invoices.quoteId, quoteId))) > 0) {
          return 'already-invoiced';
        }
        const { customerId, reference, text, language } = quote;
        const { profile, context } = await basisOf(scope, seller, now);
        const lines = (await linesOfQuote(scope, quoteId)).map(detailsOf);
        const { paymentTermsDays } = profile;
        const details = { customerId, reference, text, language, paymentTermsDays, lines };
        return addDraft(
          scope,
          { ...details, supplyFrom: null, supplyTo: null },
          { userId, today: context.today, now, quoteId },
        );
      });
    },
  };
}

/** What a notification calls an invoice (SPEC-notifications §4): its number, for who may open it. */
export const invoiceResolver: Resolver = async (scope, viewer, ids) => {
  const resolved = new Map<string, Resolved>();
  if (ids.length === 0 || !can(viewer.role, 'sales:read')) return resolved;
  const rows = await scope
    .select({ id: invoices.id, number: invoices.number })
    .from(invoices)
    .where(and(isIssued, inArray(invoices.id, [...ids])));
  for (const { id, number } of rows) {
    resolved.set(id, { label: number ?? '', path: `/invoices/${id}` });
  }
  return resolved;
};
