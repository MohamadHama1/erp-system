// The invoice form as typed (SPEC-sales §5, §16, T43): what it adds to what every document has
// (document-draft.ts), which is when it was delivered or done, and how many days there are to pay.
// - VAT is the rate on the last day of supply, so the rates to choose from follow that day.
// - The customer's address isn't in this form, so what's missing there is said on the invoice's own
//   page, with the way to the customer.
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { day } from '../../../shared/sales/document.ts';
import {
  invoiceBody,
  invoiceGaps,
  rateChangeIn,
  ratesDay,
  type Invoice,
  type InvoiceGap,
  type InvoiceInput,
} from '../../../shared/sales/invoice.ts';
import { ratesFor } from '../../../shared/sales/lines.ts';
import {
  checkDocument,
  countedLines,
  documentDraftOf,
  emptyDocument,
  previewLines,
  type Checked,
  type DocumentContext,
  type DocumentDraft,
  type LinesPreview,
} from './document-draft.ts';

export interface InvoiceDraft extends DocumentDraft {
  /** YYYY-MM-DD, or empty. */
  supplyFrom: string;
  supplyTo: string;
  /** Days, as typed. */
  paymentTermsDays: string;
}

/** A new invoice: with the company's own payment terms. */
export function emptyInvoice(context: DocumentContext, paymentTermsDays: number): InvoiceDraft {
  return {
    ...emptyDocument(context),
    supplyFrom: '',
    supplyTo: '',
    paymentTermsDays: String(paymentTermsDays),
  };
}

export function invoiceDraftOf(invoice: Invoice, locale: string): InvoiceDraft {
  return {
    ...documentDraftOf(invoice, locale),
    supplyFrom: invoice.supplyFrom ?? '',
    supplyTo: invoice.supplyTo ?? '',
    paymentTermsDays: String(invoice.paymentTermsDays),
  };
}

/** Another first day. The last one follows it until it's been given a day of its own. */
export function withSupplyFrom(
  { supplyFrom, supplyTo }: Pick<InvoiceDraft, 'supplyFrom' | 'supplyTo'>,
  next: string,
): Pick<InvoiceDraft, 'supplyFrom' | 'supplyTo'> {
  const follows = supplyTo === '' || supplyTo === supplyFrom;
  return { supplyFrom: next, supplyTo: follows ? next : supplyTo };
}

export function checkInvoice(draft: InvoiceDraft, context: DocumentContext): Checked<InvoiceInput> {
  const typed = draft.paymentTermsDays.trim();
  const isNumber = /^\d{1,4}$/.test(typed);
  return checkDocument(
    draft,
    context,
    invoiceBody,
    (shared) => ({
      ...shared,
      supplyFrom: draft.supplyFrom === '' ? null : draft.supplyFrom,
      supplyTo: draft.supplyTo === '' ? null : draft.supplyTo,
      paymentTermsDays: isNumber ? Number(typed) : 0,
    }),
    isNumber ? {} : { paymentTermsDays: 'number' },
  );
}

export interface InvoicePreview extends LinesPreview {
  /** What this form can add before it can be issued. */
  gaps: InvoiceGap[];
  rateChangesOn: IsoDate | null;
}

/** A day that's been filled in. While its year is being typed, it's one long ago: not a day yet. */
const typedDay = (typed: string): IsoDate | null => day.safeParse(typed).data ?? null;

/** The address a draft's customer has is looked at when it's saved, not here. */
const addressElsewhere = { street: '', postalCode: '', city: '' };

export function previewInvoice(
  draft: InvoiceDraft,
  { vat: today, locale }: DocumentContext,
): InvoicePreview {
  const lines = countedLines(draft, locale);
  const invoice = {
    customer: draft.customer === null ? null : { ...draft.customer, ...addressElsewhere },
    lines,
    supplyFrom: typedDay(draft.supplyFrom),
    supplyTo: typedDay(draft.supplyTo),
  };
  const context = { ...today, today: today.on };
  const onThatDay = { ...today, on: ratesDay(invoice, context) };
  // A day before the app's first rates has none to choose from: today's stay meanwhile.
  const vat = ratesFor(onThatDay).length === 0 ? today : onThatDay;
  return {
    ...previewLines(lines, vat),
    gaps: invoiceGaps(invoice, context),
    rateChangesOn: rateChangeIn(invoice, context) ?? null,
  };
}
