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
import { missingForQuotes } from '../../../shared/company/ready.ts';
import type { Country } from '../../../shared/customers/countries.ts';
import { addYears } from '../../../shared/days.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { CountryCode, IsoDate } from '../../../shared/jurisdiction/types.ts';
import {
  basisPointsOf,
  ratesFor,
  totalsOf,
  type LineDetails,
  type VatContext,
} from '../../../shared/sales/lines.ts';
import {
  printedBuyer,
  printedNotes,
  printedSeller,
  type PrintedSeller,
} from '../../../shared/sales/printed.ts';
import {
  quoteGaps,
  quotePageSize,
  shownStatus,
  validUntilFrom,
  type Quote,
  type QuoteAnswer,
  type QuoteDetails,
  type QuotePage,
  type QuoteSearch,
  type SalesBasis,
} from '../../../shared/sales/quote.ts';
import { retryOnClash } from '../../db/batches.ts';
import { customers, quoteLines, quotes } from '../../db/schema/index.ts';
import { contains } from '../../db/search.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import { createProfileStore } from '../company/store.ts';
import { todayAt } from '../company/today.ts';
import type { CompanyTransaction } from '../identity/company-record.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { takeNumber } from './numbers.ts';

type Row = typeof quotes.$inferSelect;
type LineRow = typeof quoteLines.$inferSelect;
type CustomerRow = typeof customers.$inferSelect;

/** The company as its own row in `companies` names it. */
export interface Seller {
  readonly name: string;
  readonly country: CountryCode;
}

export type QuoteProblem =
  | 'not-found'
  | 'already-sent'
  | 'changed-meanwhile'
  | 'no-such-customer'
  | 'no-such-rate'
  | 'customer-deleted'
  /** What's missing before it can be sent. */
  | { readonly missing: Quote['missing'] };

export type Written = { readonly id: string } | QuoteProblem;

/** How long a sent quote is kept when nothing came of it, counted from "valid until" (§11). */
const yearsWithoutAnswer = 2;

export interface QuoteSources {
  cipher: FieldCipher;
  /** Names of the company's members, from identity. */
  names: (scope: CompanyScope, userIds: readonly string[]) => Promise<ReadonlyMap<string, string>>;
  /** A transaction that holds the company's row. */
  transaction: CompanyTransaction;
}

const sellerAt = (companyId: string, rowId: string) => ({ companyId, column: 'seller', rowId });

/** The seller's details as a sent quote prints them. */
export function openSeller(
  cipher: FieldCipher,
  row: Pick<Row, 'id' | 'companyId'> & { seller: string },
): PrintedSeller {
  // Written by `send` below, and nothing else.
  return JSON.parse(cipher.decrypt(row.seller, sellerAt(row.companyId, row.id))) as PrintedSeller;
}

const linesOf = (scope: CompanyScope, quoteId: string): Promise<LineRow[]> =>
  scope
    .select()
    .from(quoteLines)
    .where(eq(quoteLines.quoteId, quoteId))
    .orderBy(asc(quoteLines.position));

const detailsOf = (line: LineRow): LineDetails => ({
  description: line.description,
  quantity: line.quantity,
  unit: line.unit,
  unitPrice: line.unitPrice,
  vatRate: line.vatRate,
  exemptReason: line.exemptReason,
});

/** The time of a change: always later than the one before, so no two versions look the same. */
const after = (row: Row, now: Date) =>
  new Date(Math.max(now.getTime(), row.updatedAt.getTime() + 1));

export function createQuotes({ cipher, names, transaction }: QuoteSources) {
  const profiles = createProfileStore(cipher);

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
    { profile, context }: { profile: CompanyProfile; context: VatContext },
  ) {
    const all = totalsOf(lines, context);
    const missing: Quote['missing'] = {
      quote: quoteGaps(
        {
          customer: customer === null ? null : { archived: customer.archivedAt !== null },
          lines,
          validUntil: row.validUntil,
        },
        context,
      ),
      company: missingForQuotes(context.country, profile),
    };
    return {
      lines: lines.map((line, i) => ({
        ...line,
        basisPoints: basisPointsOf(line, context),
        net: all?.lineNets[i] ?? null,
      })),
      smallBusinessExempt: context.smallBusinessExempt,
      seller: printedSeller(context.country, profile),
      // Only a code from the list is ever written.
      buyer:
        customer === null
          ? null
          : printedBuyer({ ...customer, country: customer.country as Country }),
      notes: printedNotes(context.country, profile, row.language),
      totals:
        all === undefined
          ? null
          : { perRate: all.perRate, net: all.net, vat: all.vat, total: all.total },
      missing,
    };
  }

  /** A sent quote, from the copy it keeps. */
  function sentView(row: Row, lines: readonly LineRow[]) {
    const { seller, buyerName, buyerAddress, notes, vatPerRate, net, vat, total } = row;
    if (
      seller === null ||
      buyerName === null ||
      buyerAddress === null ||
      vatPerRate === null ||
      net === null ||
      vat === null ||
      total === null
    ) {
      throw new Error('a sent quote is missing its copy');
    }
    return {
      lines: lines.map((line) => ({
        ...detailsOf(line),
        basisPoints: line.basisPoints,
        net: line.net,
      })),
      smallBusinessExempt: row.smallBusinessExempt ?? false,
      seller: openSeller(cipher, { ...row, seller }),
      buyer: { name: buyerName, ...buyerAddress },
      notes: notes ?? [],
      totals: { perRate: vatPerRate, net, vat, total },
      missing: { quote: [], company: [] },
    };
  }

  async function one(
    scope: CompanyScope,
    seller: Seller,
    id: string,
    now: Date,
  ): Promise<Quote | undefined> {
    const [found] = await scope
      .select({ quote: quotes, customer: customers })
      .from(quotes)
      .leftJoin(customers, eq(customers.id, quotes.customerId))
      .where(eq(quotes.id, id));
    if (found === undefined) return undefined;
    const { quote: row, customer } = found;
    const people = [row.createdBy, row.sentBy].filter((userId) => userId !== null);
    const [lines, nameOf] = await Promise.all([
      linesOf(scope, id),
      names(scope, [...new Set(people)]),
    ]);
    const view =
      row.status === 'draft'
        ? draftView(row, lines.map(detailsOf), customer, await basisOf(scope, seller, now))
        : sentView(row, lines);
    return {
      id,
      status: shownStatus(row, todayAt(seller.country, now)),
      number: row.number,
      customer:
        customer === null
          ? null
          : { id: customer.id, name: customer.name, archived: customer.archivedAt !== null },
      validUntil: row.validUntil as IsoDate | null,
      reference: row.reference,
      text: row.text,
      language: row.language,
      sentOn: row.status === 'draft' ? null : (row.datedOn as IsoDate),
      answeredOn: row.answeredOn as IsoDate | null,
      ...view,
      createdBy: nameOf.get(row.createdBy ?? '') ?? null,
      sentBy: nameOf.get(row.sentBy ?? '') ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** The quote's row, locked until the transaction ends. */
  async function locked(scope: CompanyScope, id: string): Promise<Row | undefined> {
    const [row] = await scope.select().from(quotes).where(eq(quotes.id, id)).for('update');
    return row;
  }

  /**
   * What stands in the way of these details: a customer who isn't the company's or is archived, unless
   * the quote was for them already, or a rate the country doesn't have.
   */
  async function refused(
    scope: CompanyScope,
    { customerId, lines }: QuoteDetails,
    context: Pick<VatContext, 'country' | 'on'>,
    row?: Row,
  ): Promise<'no-such-customer' | 'no-such-rate' | undefined> {
    if (customerId !== null && customerId !== row?.customerId) {
      const [customer] = await scope
        .select({ archivedAt: customers.archivedAt })
        .from(customers)
        .where(eq(customers.id, customerId));
      if (customer?.archivedAt !== null) return 'no-such-customer';
    }
    const known = new Set<string | null>([null, ...ratesFor(context).map((rate) => rate.id)]);
    return lines.every((line) => known.has(line.vatRate)) ? undefined : 'no-such-rate';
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

  /** Work on the company's quotes, one at a time, and again when it clashes with someone else's. */
  const write = <R>(
    companyId: string,
    work: (scope: CompanyScope, seller: Seller) => Promise<R>,
  ): Promise<R> => retryOnClash(() => transaction(companyId, work));

  return {
    one,

    /** What the form needs to know about the company. */
    async basis(scope: CompanyScope, seller: Seller, now: Date): Promise<SalesBasis> {
      const { profile, context } = await basisOf(scope, seller, now);
      return {
        smallBusinessExempt: context.smallBusinessExempt,
        today: context.on,
        missing: missingForQuotes(seller.country, profile),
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
        year === null
          ? undefined
          : and(gte(quotes.datedOn, `${year}-01-01`), lt(quotes.datedOn, `${year + 1}-01-01`)),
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
          .limit(quotePageSize)
          .offset((page - 1) * quotePageSize),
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

      const yearOf = (day: string) => Number(day.slice(0, 4));
      return {
        items: rows.map((row) => ({
          ...row,
          status: shownStatus(row, today),
          total: row.status === 'draft' ? draftTotal(row.id) : row.total,
        })),
        total: all?.total ?? 0,
        page,
        years:
          span?.from == null || span.to === null
            ? null
            : { from: yearOf(span.from), to: yearOf(span.to) },
        customer: customer ?? null,
      };
    },

    create(companyId: string, userId: string, details: QuoteDetails, now: Date): Promise<Written> {
      return write(companyId, async (scope, { country }) => {
        const today = todayAt(country, now);
        const problem = await refused(scope, details, { country, on: today });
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
        const on = todayAt(country, now);
        const problem = await refused(scope, { lines, ...details }, { country, on }, row);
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
        const { missing, buyer, totals } = view;
        if (missing.quote.length > 0 || missing.company.length > 0) return { missing };
        // The gaps above cover all three: this only tells the types so.
        if (buyer === null || totals === null || row.validUntil === null) return { missing };
        // A rate or the exemption changed since the page was opened.
        if (totals.total !== total) return 'changed-meanwhile';

        const year = Number(context.on.slice(0, 4));
        const number = await takeNumber(scope, 'quote', profile.quoteNumbering, year);
        const { name: buyerName, ...buyerAddress } = buyer;
        await scope
          .update(quotes)
          .set({
            status: 'sent',
            datedOn: context.on,
            number,
            seller: cipher.encrypt(JSON.stringify(view.seller), sellerAt(companyId, id)),
            buyerName,
            buyerAddress,
            notes: view.notes,
            smallBusinessExempt: context.smallBusinessExempt,
            vatPerRate: totals.perRate,
            net: totals.net,
            vat: totals.vat,
            total: totals.total,
            keepUntil: addYears(row.validUntil as IsoDate, yearsWithoutAnswer),
            sentBy: userId,
            updatedAt: after(row, now),
          })
          .where(eq(quotes.id, id));
        await writeLines(
          scope,
          id,
          view.lines.map((line) => ({
            ...line,
            vatRate: context.smallBusinessExempt ? null : line.vatRate,
            exemptReason: context.smallBusinessExempt ? null : line.exemptReason,
            // Every line has a rate, or something would be missing, and every total adds up.
            basisPoints: line.basisPoints ?? 0,
            net: line.net ?? 0,
          })),
        );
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
