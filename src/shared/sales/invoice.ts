// Invoices (SPEC-sales §5, §6, §10, §14, T43, T45), shared by the browser and the server so both check the
// same shapes. The server has the final say (INP-1).
// - A draft can be incomplete: `invoiceGaps` lists what's missing before it can be issued.
// - VAT is the rate on the last day of supply, in both countries (§2).
// - Nobody sends a total, a percentage, a number or an issue date: the schemas are strict, and the
//   server works those out (INP-4). An issued invoice is never sent back changed.
// - A cancellation invoice is an invoice too: it has a number from the same series, and names the one
//   it cancels.
import { z } from 'zod';
import type { CompanyProfile } from '../company/profile.ts';
import { maxPaymentTermsDays } from '../company/profile.ts';
import type { MissingField } from '../company/ready.ts';
import { getJurisdiction } from '../jurisdiction/index.ts';
import type { Totals } from '../jurisdiction/money.ts';
import type {
  CountryCode,
  EInvoiceNotice,
  EInvoiceSituation,
  InvoiceLanguage,
  IsoDate,
} from '../jurisdiction/types.ts';
import {
  day,
  documentFields,
  searchFields,
  version,
  type DocumentLine,
  type DocumentPage,
} from './document.ts';
import { lineGaps, type LineGap } from './lines.ts';
import type { Unprintable } from './printable.ts';
import type { PrintedBuyer, PrintedPayee } from './printed.ts';

/** What the database holds: an invoice, or the one that cancels it. */
export const invoiceKinds = ['invoice', 'cancellation'] as const;

/** Worked out from its dates when it's shown, never stored. The last two are a cancellation's. */
export const shownInvoiceStatuses = [
  'draft',
  'open',
  'overdue',
  'paid',
  'cancelled',
  'to-repay',
  'cancellation',
] as const;
export type ShownInvoiceStatus = (typeof shownInvoiceStatuses)[number];

const fields = {
  ...documentFields,
  /** The first and the last day it was delivered or done. The same day twice for a single one. */
  supplyFrom: day.nullable(),
  supplyTo: day.nullable(),
  paymentTermsDays: z.int().min(0).max(maxPaymentTermsDays),
};

const inOrder = ({
  supplyFrom,
  supplyTo,
}: {
  supplyFrom: string | null;
  supplyTo: string | null;
}) => supplyFrom === null || supplyTo === null || supplyFrom <= supplyTo;
const wrongOrder = { path: ['supplyTo'], message: 'order' };

/** A new draft (`POST …/invoices`). Who made it is the session's. */
export const invoiceBody = z.object(fields).strict().refine(inOrder, wrongOrder);
export type InvoiceInput = z.input<typeof invoiceBody>;
export type InvoiceDetails = z.output<typeof invoiceBody>;

/** A changed draft (`PUT …/invoices/:id`), with the `updatedAt` the change started from. */
export const invoiceSaveBody = z
  .object({ ...fields, updatedAt: version })
  .strict()
  .refine(inOrder, wrongOrder);

/**
 * What somebody has to say yes to before an invoice goes out: the company's own country's VAT for a
 * buyer in another one (§5), or a PDF where the law asks for a structured e-invoice (§10). An
 * invoice never needs both: the second is only for buyers at home.
 */
export const invoiceConfirmations = ['foreign-vat', 'e-invoice'] as const;
export type InvoiceConfirmation = (typeof invoiceConfirmations)[number];

/**
 * Issuing (`POST …/invoices/:id/issue`): the version, the fingerprint of all it prints and the
 * confirmation, as the review showed them. They're only compared with the server's own. If one
 * differs, nothing is issued.
 */
export const invoiceIssueBody = z
  .object({
    updatedAt: version,
    printed: z.string().regex(/^[0-9a-f]{64}$/),
    confirmed: z.enum(invoiceConfirmations).nullable(),
  })
  .strict();
export type InvoiceIssue = z.input<typeof invoiceIssueBody>;

/**
 * The day its money arrived, or none to undo that (`POST …/invoices/:id/payment`). For a cancellation
 * it's the day the money went back. Always all of it: there are no part payments (§6).
 */
export const invoicePaymentBody = z.object({ paidOn: day.nullable(), updatedAt: version }).strict();
export type InvoicePayment = z.input<typeof invoicePaymentBody>;

/** Cancelling (`POST …/invoices/:id/cancel`), from the version the page showed. */
export const invoiceCancelBody = z.object({ updatedAt: version }).strict();
export type InvoiceCancel = z.input<typeof invoiceCancelBody>;

/** A page of the list (`POST …/invoices/search`): a POST for the same reason as the quotes'. */
export const invoiceSearchBody = z
  .object({ ...searchFields, status: z.enum(shownInvoiceStatuses).nullable() })
  .strict();
export type InvoiceSearch = z.output<typeof invoiceSearchBody>;

/** One line of the list. */
export interface InvoiceListItem {
  id: string;
  /** Null for a draft. */
  number: string | null;
  status: ShownInvoiceStatus;
  /** As it's printed once it's issued. Null for a draft that has none yet. */
  customerName: string | null;
  reference: string | null;
  /** The day it was issued, or a draft was started. */
  datedOn: string;
  dueOn: string | null;
  /** In öre or cents. Null for a draft that comes to more than an invoice can hold. */
  total: number | null;
}

export type InvoicePage = DocumentPage<InvoiceListItem>;

export type InvoiceGap =
  | 'customer'
  | 'customerArchived'
  | 'customerStreet'
  | 'customerPostalCode'
  | 'customerCity'
  | 'supply'
  | 'supplyAhead'
  | 'supplyTooEarly'
  | 'rateChanged'
  | LineGap;

/** One invoice, as its page shows it: a draft as it would be printed now, an issued one as it was. */
export interface Invoice {
  id: string;
  status: ShownInvoiceStatus;
  number: string | null;
  /** The customer it's for, by their name now. Null without one, or once they were deleted. */
  customer: { id: string; name: string; archived: boolean } | null;
  /** The quote it was made from, while there is one. */
  quote: { id: string; number: string | null } | null;
  lines: DocumentLine[];
  supplyFrom: IsoDate | null;
  supplyTo: IsoDate | null;
  paymentTermsDays: number;
  reference: string | null;
  text: string | null;
  language: InvoiceLanguage;
  /** Null for a draft. */
  issuedOn: IsoDate | null;
  /** Null for a draft, and for a cancellation: nothing is due on one. */
  dueOn: IsoDate | null;
  /**
   * For a cancellation: the invoice it cancels, by the number and the date it prints. The ID is null
   * once that invoice's time is over (§11).
   */
  cancels: { id: string | null; number: string; issuedOn: IsoDate } | null;
  /** The cancellation of this invoice, once it has one. */
  cancelledBy: { id: string; number: string | null } | null;
  /** The day its money arrived. For a cancellation, the day it went back. */
  paidOn: IsoDate | null;
  /** The days that can be entered for that now, or null when none can. */
  paymentDays: { from: IsoDate; to: IsoDate } | null;
  smallBusinessExempt: boolean;
  seller: PrintedPayee;
  buyer: PrintedBuyer | null;
  /** The notes the law asks for, in the document's language. */
  notes: string[];
  /** In öre or cents. Null for a draft that comes to more than an invoice can hold. */
  totals: Omit<Totals, 'lineNets'> | null;
  /** What's missing before a draft can be issued. Empty for an issued one. */
  missing: { invoice: InvoiceGap[]; company: MissingField[] };
  /** What a draft has that its PDF can't show, which stops it too. Empty for an issued one. */
  unprintable: Unprintable[];
  /** The first day of another VAT rate within a draft's period, which it can't go across. */
  rateChangesOn: IsoDate | null;
  /** What whoever issued it had to say yes to, if anything. */
  confirmed: InvoiceConfirmation | null;
  createdBy: string | null;
  issuedBy: string | null;
  /** Who entered `paidOn`. */
  paidBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What the review page shows before a draft is issued (`GET …/invoices/:id/review`). */
export interface InvoiceReview {
  invoice: Invoice;
  /** The day it's issued if it goes out now, and when it's due then. */
  today: IsoDate;
  dueOn: IsoDate;
  /** Stands for all it would print. Another bank account or address gives another one. */
  printed: string;
  confirm: InvoiceConfirmation | null;
  /** For a sale where the law asks for a structured e-invoice, now or soon. */
  eInvoice: EInvoiceNotice | null;
  /** This year's invoices with this one, when they pass the small-business exemption's limit. */
  overLimit: { limit: number; invoiced: number } | null;
}

/** What decides where an invoice stands (§6). */
export interface InvoiceState {
  readonly issuedOn: string | null;
  readonly dueOn: string | null;
  /** The day its money arrived, or for a cancellation went back. */
  readonly paidOn: string | null;
  /** Whether it has a cancellation. */
  readonly cancelled: boolean;
  /** For a cancellation: the day the invoice it cancels was paid, if it was. */
  readonly cancels: { readonly paidOn: string | null } | null;
}

/** The status an invoice shows on a day (§6). */
export function shownInvoiceStatus(
  { issuedOn, dueOn, paidOn, cancelled, cancels }: InvoiceState,
  today: IsoDate,
): ShownInvoiceStatus {
  if (issuedOn === null) return 'draft';
  if (cancels !== null) {
    return cancels.paidOn !== null && paidOn === null ? 'to-repay' : 'cancellation';
  }
  if (cancelled) return 'cancelled';
  if (paidOn !== null) return 'paid';
  return dueOn !== null && dueOn < today ? 'overdue' : 'open';
}

/**
 * The days its money can have arrived on: from the first day of supply to today (§6). For a
 * cancellation, the days it can have gone back on, from the day it arrived. Null when there's nothing
 * to enter: a draft, a cancelled invoice, or the cancellation of one that was never paid.
 */
export function paymentDays(
  { issuedOn, cancelled, cancels, supplyFrom }: InvoiceState & { supplyFrom: string | null },
  today: IsoDate,
): Invoice['paymentDays'] {
  const from = cancels === null ? supplyFrom : cancels.paidOn;
  if (issuedOn === null || cancelled || from === null) return null;
  return { from: from as IsoDate, to: today };
}

export interface InvoiceDraft {
  readonly customer:
    ({ archived: boolean } & Pick<CompanyProfile, 'street' | 'postalCode' | 'city'>) | null;
  readonly lines: Parameters<typeof lineGaps>[0];
  readonly supplyFrom: IsoDate | null;
  readonly supplyTo: IsoDate | null;
}

export interface InvoiceContext {
  readonly country: CountryCode;
  readonly smallBusinessExempt: boolean;
  /** The day it is at the company. */
  readonly today: IsoDate;
}

/** The day a draft's VAT rates are taken from: the last day of supply, or today until it has one. */
export const ratesDay = (
  { supplyTo }: Pick<InvoiceDraft, 'supplyTo'>,
  { today }: Pick<InvoiceContext, 'today'>,
): IsoDate => supplyTo ?? today;

/**
 * The first day on which one of the lines has another VAT rate, within the period of supply. Such a
 * supply needs an invoice for each side of that day (§5).
 */
export function rateChangeIn(
  { lines, supplyFrom, supplyTo }: Pick<InvoiceDraft, 'lines' | 'supplyFrom' | 'supplyTo'>,
  { country, smallBusinessExempt }: Pick<InvoiceContext, 'country' | 'smallBusinessExempt'>,
): IsoDate | undefined {
  if (smallBusinessExempt || supplyFrom === null || supplyTo === null) return undefined;
  const { vat } = getJurisdiction(country);
  return lines
    .flatMap(({ vatRate }) => {
      const change = vatRate === null ? undefined : vat.rateChange(vatRate, supplyFrom, supplyTo);
      return change === undefined ? [] : [change];
    })
    .sort()[0];
}

/** What a draft still needs before it can be issued, in the form's order. */
export function invoiceGaps(invoice: InvoiceDraft, context: InvoiceContext): InvoiceGap[] {
  const { customer, lines, supplyFrom, supplyTo } = invoice;
  const { country, smallBusinessExempt, today } = context;
  const gaps: InvoiceGap[] = [];
  if (customer === null) gaps.push('customer');
  else {
    if (customer.archived) gaps.push('customerArchived');
    if (customer.street === null) gaps.push('customerStreet');
    if (customer.postalCode === null) gaps.push('customerPostalCode');
    if (customer.city === null) gaps.push('customerCity');
  }

  if (supplyFrom === null || supplyTo === null) gaps.push('supply');
  else if (supplyTo > today) gaps.push('supplyAhead');
  else if (!smallBusinessExempt && getJurisdiction(country).vat.rates(supplyFrom).length === 0) {
    // No rate is known for that day, so nothing about the lines' VAT can be said either.
    gaps.push('supplyTooEarly');
    return lines.length === 0 ? [...gaps, 'lines'] : gaps;
  }

  if (rateChangeIn(invoice, context) !== undefined) gaps.push('rateChanged');
  gaps.push(...lineGaps(lines, { country, smallBusinessExempt, on: ratesDay(invoice, context) }));
  return gaps;
}

type Sale = EInvoiceSituation & { readonly country: CountryCode };

export function eInvoiceNoticeFor({ country, ...sale }: Sale): EInvoiceNotice | undefined {
  return getJurisdiction(country).invoiceRules.eInvoices?.noticeFor(sale);
}

export function confirmationFor(sale: Sale): InvoiceConfirmation | null {
  if (sale.buyer.country !== sale.country) return 'foreign-vat';
  const notice = eInvoiceNoticeFor(sale);
  return notice === undefined || notice.pdf === 'allowed' ? null : 'e-invoice';
}
