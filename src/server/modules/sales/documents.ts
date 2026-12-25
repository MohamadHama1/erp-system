// What quotes and invoices do alike on the server (SPEC-sales §3, §5, §8, T43): what a draft prints,
// the copy a document keeps of it when it goes out, with the seller's details sealed (DB-3), and what
// stands in the way of a draft.
import { and, eq, gte, lt } from 'drizzle-orm';
import type { MySqlColumn } from 'drizzle-orm/mysql-core';
import type { CompanyProfile } from '../../../shared/company/profile.ts';
import type { Country } from '../../../shared/customers/countries.ts';
import type { Totals } from '../../../shared/jurisdiction/money.ts';
import type { CountryCode, InvoiceLanguage, IsoDate } from '../../../shared/jurisdiction/types.ts';
import type { DocumentLine } from '../../../shared/sales/document.ts';
import {
  basisPointsOf,
  totalsOf,
  type LineDetails,
  type VatContext,
} from '../../../shared/sales/lines.ts';
import {
  printedBuyer,
  printedNotes,
  type PrintedBuyer,
  type PrintedSeller,
} from '../../../shared/sales/printed.ts';
import { retryOnClash } from '../../db/batches.ts';
import { customers, type quoteLines, type quotes } from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import type { CompanyTransaction } from '../identity/company-record.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { RequestIdentity } from '../identity/tenant.ts';

export type CustomerRow = typeof customers.$inferSelect;

/** The company as its own row in `companies` names it. */
export interface Seller {
  readonly name: string;
  readonly country: CountryCode;
}

/** The company of whoever is signed in. */
export const sellerOf = (me: RequestIdentity): Seller => ({
  name: me.companyName,
  country: me.country,
});

export interface SalesSources {
  cipher: FieldCipher;
  /** Names of the company's members, from identity. */
  names: (scope: CompanyScope, userIds: readonly string[]) => Promise<ReadonlyMap<string, string>>;
  /** A transaction that holds the company's row. */
  transaction: CompanyTransaction;
}

const sellerAt = (companyId: string, rowId: string) => ({ companyId, column: 'seller', rowId });

/** The seller's details as the document prints them. An invoice's have the bank accounts too. */
export const openSeller = <Printed extends PrintedSeller>(
  cipher: FieldCipher,
  row: { id: string; companyId: string; seller: string | null },
): Printed => {
  if (row.seller === null) throw new Error('a document that went out is missing its copy');
  // Written by `copyOf` below, and nothing else.
  return JSON.parse(cipher.decrypt(row.seller, sellerAt(row.companyId, row.id))) as Printed;
};

/** A quote's or an invoice's: they have the same columns, but for whose it is. */
type LineRow = Omit<typeof quoteLines.$inferSelect, 'quoteId'>;

/** What someone typed on a line, which is all a draft holds. */
export const detailsOf = (line: Pick<LineRow, keyof LineDetails>): LineDetails => ({
  description: line.description,
  quantity: line.quantity,
  unit: line.unit,
  unitPrice: line.unitPrice,
  vatRate: line.vatRate,
  exemptReason: line.exemptReason,
});

/** What a draft would print, worked out each time it's shown. The seller's details come on top. */
export function draftContent(
  lines: readonly LineDetails[],
  customer: CustomerRow | null,
  language: InvoiceLanguage,
  { profile, context }: { profile: CompanyProfile; context: VatContext },
) {
  const all = totalsOf(lines, context);
  return {
    lines: lines.map((line, i): DocumentLine => ({
      ...line,
      basisPoints: basisPointsOf(line, context),
      net: all?.lineNets[i] ?? null,
    })),
    smallBusinessExempt: context.smallBusinessExempt,
    // Only a code from the list is ever written.
    buyer:
      customer === null
        ? null
        : printedBuyer({ ...customer, country: customer.country as Country }),
    notes: printedNotes(context.country, profile, language),
    totals:
      all === undefined
        ? null
        : { perRate: all.perRate, net: all.net, vat: all.vat, total: all.total },
  };
}

export interface Content extends Omit<ReturnType<typeof draftContent>, 'buyer' | 'totals'> {
  buyer: PrintedBuyer;
  totals: Omit<Totals, 'lineNets'>;
}

/** The copy a document keeps when it goes out (§8), to be written with its number. */
export function copyOf(
  cipher: FieldCipher,
  row: { companyId: string; id: string },
  seller: PrintedSeller,
  { buyer: { name: buyerName, ...buyerAddress }, notes, smallBusinessExempt, totals }: Content,
) {
  return {
    seller: cipher.encrypt(JSON.stringify(seller), sellerAt(row.companyId, row.id)),
    buyerName,
    buyerAddress,
    notes,
    smallBusinessExempt,
    vatPerRate: totals.perRate,
    net: totals.net,
    vat: totals.vat,
    total: totals.total,
  };
}

/** The lines it keeps with that. Every line has a rate by then, and every total adds up. */
export const lineCopies = ({ lines, smallBusinessExempt }: Content) =>
  lines.map((line) => ({
    ...line,
    vatRate: smallBusinessExempt ? null : line.vatRate,
    exemptReason: smallBusinessExempt ? null : line.exemptReason,
    basisPoints: line.basisPoints ?? 0,
    net: line.net ?? 0,
  }));

type Copied = 'smallBusinessExempt' | 'buyerName' | 'buyerAddress' | 'notes' | 'vatPerRate';
type CopyRow = Pick<typeof quotes.$inferSelect, Copied | 'net' | 'vat' | 'total'>;

/** What a document that went out printed, from the copy it keeps. */
export function keptContent(row: CopyRow, lines: readonly LineRow[]): Content {
  const { buyerName, buyerAddress, notes, vatPerRate, net, vat, total } = row;
  if (
    buyerName === null ||
    buyerAddress === null ||
    vatPerRate === null ||
    net === null ||
    vat === null ||
    total === null
  ) {
    throw new Error('a document that went out is missing its copy');
  }
  return {
    lines: lines.map((line) => ({
      ...detailsOf(line),
      basisPoints: line.basisPoints,
      net: line.net,
    })),
    smallBusinessExempt: row.smallBusinessExempt ?? false,
    buyer: { name: buyerName, ...buyerAddress },
    notes: notes ?? [],
    totals: { perRate: vatPerRate, net, vat, total },
  };
}

/** What a cancellation printed of the invoice it cancels (§6). Null for any other. */
export const keptCancels = (row: {
  cancelsNumber: string | null;
  cancelsDatedOn: string | null;
}): { number: string; issuedOn: IsoDate } | null =>
  row.cancelsNumber === null || row.cancelsDatedOn === null
    ? null
    : { number: row.cancelsNumber, issuedOn: row.cancelsDatedOn as IsoDate };

/** The time of a change: always later than the one before, so no two versions look the same. */
export const after = (row: { updatedAt: Date }, now: Date) =>
  new Date(Math.max(now.getTime(), row.updatedAt.getTime() + 1));

/**
 * What stands in the way of a draft's details: a customer who isn't the company's or is archived,
 * unless the draft was for them already, or a rate that isn't one of the country's.
 */
export async function refusedDetails(
  scope: CompanyScope,
  { customerId, lines }: { customerId: string | null; lines: readonly LineDetails[] },
  rateIds: readonly string[],
  row?: { customerId: string | null },
): Promise<'no-such-customer' | 'no-such-rate' | undefined> {
  if (customerId !== null && customerId !== row?.customerId) {
    const [customer] = await scope
      .select({ archivedAt: customers.archivedAt })
      .from(customers)
      .where(eq(customers.id, customerId));
    if (customer?.archivedAt !== null) return 'no-such-customer';
  }
  const known = new Set<string | null>([null, ...rateIds]);
  return lines.every((line) => known.has(line.vatRate)) ? undefined : 'no-such-rate';
}

/** Work on one company's documents, one at a time, and again when it clashes with someone else's. */
export const companyWriter =
  (transaction: CompanyTransaction) =>
  <R>(companyId: string, work: (scope: CompanyScope, seller: Seller) => Promise<R>): Promise<R> =>
    retryOnClash(() => transaction(companyId, work));

/** The rows whose day is in `year`, or all of them. */
export const inYear = (day: MySqlColumn, year: number | null) =>
  year === null ? undefined : and(gte(day, `${year}-01-01`), lt(day, `${year + 1}-01-01`));

const yearOf = (day: string) => Number(day.slice(0, 4));

/** The first and the last year there's anything from, for the list's filter. */
export const yearSpan = (span: { from: string | null; to: string | null } | undefined) =>
  span?.from == null || span.to === null ? null : { from: yearOf(span.from), to: yearOf(span.to) };

/** The year a document that goes out on `day` counts in. */
export const numberYear = (day: IsoDate) => yearOf(day);

/** Who did what, by their names now: null for someone who was deleted, or for nobody. */
export async function namesOf(
  names: SalesSources['names'],
  scope: CompanyScope,
  userIds: readonly (string | null)[],
): Promise<(userId: string | null) => string | null> {
  const known = await names(scope, [...new Set(userIds.filter((id) => id !== null))]);
  return (userId) => known.get(userId ?? '') ?? null;
}

/** The customer a document is for, as its page and a list's filter link to them. */
export const customerLink = (customer: CustomerRow | null) =>
  customer === null
    ? null
    : { id: customer.id, name: customer.name, archived: customer.archivedAt !== null };
