// Reading and writing quotes (SPEC-sales §3, §4, §7, §8, T42), always through the company scope
// (TEN-1). Only Owners and Managers reach them, and they reach them all.
// - A draft holds what someone typed. Its totals and what it would print are worked out each time
//   it's shown, from the company, the customer and the rates of that day.
// - Sending gives it its number and copies all of that, and from then on it's shown from the copy.
//   The seller's copy is sealed, bound to its row (DB-3).
// - Every write locks the company's row first, as deletions and the company's own settings do, so they
//   take turns: the number is the next one, and the country can't change under a new quote.
import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, gte, inArray, lt, max, min, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { CompanyProfile } from '../../../shared/company/profile.ts';
import { missingForInvoicing, missingForQuotes } from '../../../shared/company/ready.ts';
import { addYears } from '../../../shared/days.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import {
  ratesFor,
  totalsOf,
  type LineDetails,
  type VatContext,
} from '../../../shared/sales/lines.ts';
import { documentPageSize, type SalesBasis } from '../../../shared/sales/document.ts';
import { unprintable } from '../../../shared/sales/printable.ts';
import { printedSeller } from '../../../shared/sales/printed.ts';
import {
  quoteGaps,
  shownStatus,
  validUntilFrom,
  type Quote,
  type QuoteAnswer,
  type QuoteDetails,
  type QuotePage,
  type QuoteSearch,
} from '../../../shared/sales/quote.ts';
import { customers, invoices, quoteLines, quotes } from '../../db/schema/index.ts';
import { contains } from '../../db/search.ts';
import { createProfileStore } from '../company/store.ts';
import { todayAt } from '../company/today.ts';
import type { CompanyScope } from '../identity/scope.ts';
import {
  after,
  companyWriter,
  copyOf,
  customerLink,
  detailsOf,
  draftContent,
  inYear,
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

type Row = typeof quotes.$inferSelect;
type LineRow = typeof quoteLines.$inferSelect;

export type QuoteProblem =
  | 'not-found'
  | 'already-sent'
  | 'changed-meanwhile'
  | 'no-such-customer'
  | 'no-such-rate'
  | 'customer-deleted'
  | 'already-invoiced'
  /** What's missing before it can be sent, or can't be printed. */
  | Pick<Quote, 'missing' | 'unprintable'>;

export type Written = { readonly id: string } | QuoteProblem;

/** How long a sent quote is kept when nothing came of it, counted from "valid until" (§11). */
const yearsWithoutAnswer = 2;

export const linesOf = (scope: CompanyScope, quoteId: string): Promise<LineRow[]> =>
  scope
    .select()
    .from(quoteLines)
    .where(eq(quoteLines.quoteId, quoteId))
    .orderBy(asc(quoteLines.position));

/** The rates a quote's lines can have: those of the day. */
const rateIds = (country: Seller['country'], on: IsoDate) =>
  ratesFor({ country, on }).map((rate) => rate.id);

export function createQuotes({ cipher, names, transaction }: SalesSources) {
  const profiles = createProfileStore(cipher);
  const write = companyWriter(transaction);

  /** The company's profile, and what decides the VAT of a quote that isn't sent yet. */
  async function basisOf(
    scope: CompanyScope,
    seller: Seller,
    now: Date,
  ): Promise<{ profile: CompanyProfile; context: VatContext }> {
    const { profile } = await profiles.read(scope, seller);
    const on = todayAt(seller.country, now);
    const { smallBusinessExempt } = profile;
    return { profile, context: { country: seller.country, smallBusinessExempt, on } };
  }

  /** A draft as it would be printed today, with what's missing before it can be sent. */
  function draftView(
    row: Row,
    lines: readonly LineDetails[],
    customer: CustomerRow | null,
    basis: { profile: CompanyProfile; context: VatContext },
  ) {
    const { profile, context } = basis;
    const { validUntil } = row;
    const buyer = customer === null ? null : { archived: customer.archivedAt !== null };
    const printed = {
      ...draftContent(lines, customer, row.language, basis),
      seller: printedSeller(context.country, profile),
    };
    return {
      ...printed,
      missing: {
        quote: quoteGaps({ customer: buyer, lines, validUntil }, context),
        company: missingForQuotes(context.country, profile),
      } satisfies Quote['missing'],
      unprintable: unprintable({ ...printed, reference: row.reference, text: row.text }),
    };
  }

  /** A sent quote, from the copy it keeps. */
  const sentView = (row: Row, lines: readonly LineRow[]) => ({
    ...keptContent(row, lines),
    seller: openSeller(cipher, row),
    missing: { quote: [], company: [] },
    unprintable: [],
  });

  async function one(
    scope: CompanyScope,
    seller: Seller,
    id: string,
    now: Date,
  ): Promise<Quote | undefined> {
    const [found] = await scope
      .select({
        quote: quotes,
        customer: customers,
        invoice: { id: invoices.id, number: invoices.number },
      })
      .from(quotes)
      .leftJoin(customers, eq(customers.id, quotes.customerId))
      .leftJoin(invoices, eq(invoices.quoteId, quotes.id))
      .where(eq(quotes.id, id));
    if (found === undefined) return undefined;
    const { quote: row, customer, invoice } = found;
    // One after the other: many people at once then don't fill the queue for a connection.
    const lines = await linesOf(scope, id);
    const nameOf = await namesOf(names, scope, [row.createdBy, row.sentBy]);
    const view =
      row.status === 'draft'
        ? draftView(row, lines.map(detailsOf), customer, await basisOf(scope, seller, now))
        : sentView(row, lines);
    return {
      id,
      status: shownStatus(row, todayAt(seller.country, now)),
      number: row.number,
      customer: customerLink(customer),
      invoice,
      validUntil: row.validUntil as IsoDate | null,
      reference: row.reference,
      text: row.text,
      language: row.language,
      sentOn: row.status === 'draft' ? null : (row.datedOn as IsoDate),
      answeredOn: row.answeredOn as IsoDate | null,
      ...view,
      createdBy: nameOf(row.createdBy),
      sentBy: nameOf(row.sentBy),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** The quote's row, locked until the transaction ends. */
  async function locked(scope: CompanyScope, id: string): Promise<Row | undefined> {
    const [row] = await scope.select().from(quotes).where(eq(quotes.id, id)).for('update');
    return row;
  }

  /** Writes a quote's lines in place of the ones it had. */
  async function writeLines(
    scope: CompanyScope,
    quoteId: string,
    lines: readonly (LineDetails & { basisPoints?: number; net?: number })[],
  ): Promise<void> {
    // By their own IDs: deleting "all of its lines" when there are none would lock an empty stretch
    // of the index, and two companies' quotes could then stop each other.
    const had = await scope
      .select({ id: quoteLines.id })
      .from(quoteLines)
      .where(eq(quoteLines.quoteId, quoteId));
    if (had.length > 0) {
      const ids = had.map((line) => line.id);
      await scope.delete(quoteLines).where(inArray(quoteLines.id, ids));
    }
    if (lines.length === 0) return;
    await scope
      .insert(quoteLines)
      .values(lines.map((line, position) => ({ id: randomUUID(), quoteId, position, ...line })));
  }

  /** Adds a draft in the name of whoever is signed in. */
  async function addDraft(
    scope: CompanyScope,
    { lines, ...details }: QuoteDetails,
    { userId, today, now }: { userId: string; today: IsoDate; now: Date },
  ): Promise<{ id: string }> {
    const id = randomUUID();
    await scope.insert(quotes).values({
      id,
      status: 'draft',
      ...details,
      datedOn: today,
      createdBy: userId,
      createdAt: now,
      updatedAt: now,
    });
    await writeLines(scope, id, lines);
    return { id };
  }

  return {
    one,

    /** What the form needs to know about the company. */
    async basis(scope: CompanyScope, seller: Seller, now: Date): Promise<SalesBasis> {
      const { profile, context } = await basisOf(scope, seller, now);
      return {
        smallBusinessExempt: context.smallBusinessExempt,
        today: context.on,
        paymentTermsDays: profile.paymentTermsDays,
        missing: {
          quotes: missingForQuotes(seller.country, profile),
          invoices: missingForInvoicing(seller.country, profile),
        },
      };
    },

    /** One page of the quotes that match, the newest first, and how many do in all. */
    async search(
      scope: CompanyScope,
      seller: Seller,
      { search, status, customerId, year, page }: QuoteSearch,
      now: Date,
    ): Promise<QuotePage> {
      const today = todayAt(seller.country, now);
      // As it's shown: the name a sent quote prints, or a draft's customer by their name now.
      const customerName = sql<string | null>`coalesce(${quotes.buyerName}, ${customers.name})`;
      let inStatus: SQL | undefined;
      if (status === 'sent' || status === 'expired') {
        const day = status === 'sent' ? gte : lt;
        inStatus = and(eq(quotes.status, 'sent'), day(quotes.validUntil, today));
      } else if (status !== null) inStatus = eq(quotes.status, status);
      const where = and(
        inStatus,
        customerId === null ? undefined : eq(quotes.customerId, customerId),
        inYear(quotes.datedOn, year),
        search === ''
          ? undefined
          : or(
              contains(quotes.number, search),
              contains(customerName, search),
              contains(quotes.reference, search),
            ),
      );
      const [rows, [all], [span], [customer]] = await Promise.all([
        scope
          .select({
            id: quotes.id,
            number: quotes.number,
            status: quotes.status,
            customerName,
            reference: quotes.reference,
            datedOn: quotes.datedOn,
            validUntil: quotes.validUntil,
            total: quotes.total,
          })
          .from(quotes)
          .leftJoin(customers, eq(customers.id, quotes.customerId))
          .where(where)
          // The ID last keeps pages from overlapping.
          .orderBy(desc(quotes.datedOn), desc(quotes.createdAt), asc(quotes.id))
          .limit(documentPageSize)
          .offset((page - 1) * documentPageSize),
        scope
          .select({ total: count() })
          .from(quotes)
          .leftJoin(customers, eq(customers.id, quotes.customerId))
          .where(where),
        scope.select({ from: min(quotes.datedOn), to: max(quotes.datedOn) }).from(quotes),
        customerId === null
          ? Promise.resolve([])
          : scope
              .select({ id: customers.id, name: customers.name })
              .from(customers)
              .where(eq(customers.id, customerId)),
      ]);

      // Only a sent quote has a total of its own: a draft's is what it comes to today.
      const drafts = rows.filter((row) => row.status === 'draft').map((row) => row.id);
      const linesIn = new Map<string, LineDetails[]>(drafts.map((id) => [id, []]));
      let draftContext: VatContext | undefined;
      if (drafts.length > 0) {
        const [{ context }, lines] = await Promise.all([
          basisOf(scope, seller, now),
          scope.select().from(quoteLines).where(inArray(quoteLines.quoteId, drafts)),
        ]);
        for (const line of lines) linesIn.get(line.quoteId)?.push(detailsOf(line));
        draftContext = context;
      }
      const draftTotal = (id: string): number | null =>
        draftContext === undefined
          ? null
          : (totalsOf(linesIn.get(id) ?? [], draftContext)?.total ?? null);

      return {
        items: rows.map((row) => ({
          ...row,
          status: shownStatus(row, today),
          total: row.status === 'draft' ? draftTotal(row.id) : row.total,
        })),
        total: all?.total ?? 0,
        page,
        years: yearSpan(span),
        customer: customer ?? null,
      };
    },

    create(companyId: string, userId: string, details: QuoteDetails, now: Date): Promise<Written> {
      return write(companyId, async (scope, { country }) => {
        const today = todayAt(country, now);
        const problem = await refusedDetails(scope, details, rateIds(country, today));
        return problem ?? addDraft(scope, details, { userId, today, now });
      });
    },

    /** Saves a change to a draft that started from the version of `basedOn`. */
    save(
      companyId: string,
      id: string,
      { lines, ...details }: QuoteDetails,
      { basedOn, now }: { basedOn: Date; now: Date },
    ): Promise<Written> {
      return write(companyId, async (scope, { country }) => {
        const row = await locked(scope, id);
        if (row === undefined) return 'not-found';
        if (row.status !== 'draft') return 'already-sent';
        if (row.updatedAt.getTime() !== basedOn.getTime()) return 'changed-meanwhile';
        const rates = rateIds(country, todayAt(country, now));
        const problem = await refusedDetails(scope, { lines, ...details }, rates, row);
        if (problem !== undefined) return problem;
        await scope
          .update(quotes)
          .set({ ...details, updatedAt: after(row, now) })
          .where(eq(quotes.id, id));
        await writeLines(scope, id, lines);
        return { id };
      });
    },

    /** Deletes a draft. Anything that was sent stays. */
    remove(companyId: string, id: string): Promise<Written> {
      return write(companyId, async (scope) => {
        const row = await locked(scope, id);
        if (row === undefined) return 'not-found';
        if (row.status !== 'draft') return 'already-sent';
        await scope.delete(quotes).where(eq(quotes.id, id));
        return { id };
      });
    },

    /**
     * Marks a draft as sent (§3): gives it its number, keeps a copy of all it prints, and locks it.
     * Nothing happens when the version or the total isn't the one the person saw.
     */
    send(
      companyId: string,
      userId: string,
      id: string,
      { basedOn, total, now }: { basedOn: Date; total: number; now: Date },
    ): Promise<Written> {
      return write(companyId, async (scope, seller) => {
        const row = await locked(scope, id);
        if (row === undefined) return 'not-found';
        if (row.status !== 'draft') return 'already-sent';
        if (row.updatedAt.getTime() !== basedOn.getTime()) return 'changed-meanwhile';
        const basis = await basisOf(scope, seller, now);
        const { context, profile } = basis;
        const [customer] =
          row.customerId === null
            ? []
            : await scope.select().from(customers).where(eq(customers.id, row.customerId));
        const lines = (await linesOf(scope, id)).map(detailsOf);
        const view = draftView(row, lines, customer ?? null, basis);
        const { missing, unprintable, buyer, totals } = view;
        const notReady = { missing, unprintable };
        if ([missing.quote, missing.company, unprintable].some((of) => of.length > 0)) {
          return notReady;
        }
        // The gaps above cover all three: this only tells the types so.
        if (buyer === null || totals === null || row.validUntil === null) return notReady;
        // A rate or the exemption changed since the page was opened.
        if (totals.total !== total) return 'changed-meanwhile';

        const year = numberYear(context.on);
        const number = await takeNumber(scope, 'quote', profile.quoteNumbering, year);
        const content = { ...view, buyer, totals };
        await scope
          .update(quotes)
          .set({
            status: 'sent',
            datedOn: context.on,
            number,
            ...copyOf(cipher, row, view.seller, content),
            keepUntil: addYears(row.validUntil as IsoDate, yearsWithoutAnswer),
            sentBy: userId,
            updatedAt: after(row, now),
          })
          .where(eq(quotes.id, id));
        await writeLines(scope, id, lineCopies(content));
        return { id };
      });
    },

    /** Enters the customer's answer, or undoes it, when the status is still the one shown (§3). */
    answer(companyId: string, id: string, { from, to }: QuoteAnswer, now: Date): Promise<Written> {
      return write(companyId, async (scope, { country }) => {
        const row = await locked(scope, id);
        if (row === undefined) return 'not-found';
        if (row.status !== from || row.validUntil === null) return 'changed-meanwhile';
        // Kept only because it was accepted: the rest went with the customer (§12).
        if (from === 'accepted' && row.customerId === null) return 'customer-deleted';
        // An invoice made from it rests on the customer having said yes (§3).
        if (from === 'accepted' && (await scope.count(invoices, eq(invoices.quoteId, id))) > 0) {
          return 'already-invoiced';
        }
        const today = todayAt(country, now);
        await scope
          .update(quotes)
          .set({
            status: to,
            answeredOn: to === 'sent' ? null : today,
            keepUntil:
              to === 'accepted'
                ? getJurisdiction(country).retention.keepUntil('correspondence', today)
                : addYears(row.validUntil as IsoDate, yearsWithoutAnswer),
            updatedAt: after(row, now),
          })
          .where(eq(quotes.id, id));
        return { id };
      });
    },

    /** A new draft with the same customer, lines and texts: how a sent quote gets corrected (§3). */
    copy(companyId: string, userId: string, id: string, now: Date): Promise<Written> {
      return write(companyId, async (scope, { country }) => {
        const [row] = await scope.select().from(quotes).where(eq(quotes.id, id));
        if (row === undefined) return 'not-found';
        const { customerId, reference, text, language } = row;
        const today = todayAt(country, now);
        const lines = (await linesOf(scope, id)).map(detailsOf);
        return addDraft(
          scope,
          { customerId, reference, text, language, validUntil: validUntilFrom(today), lines },
          { userId, today, now },
        );
      });
    },
  };
}
