// What a draft still needs before it can go out, in words (SPEC-sales §3, §5, §16).
import type { TFunction } from 'i18next';
import type { InvoiceGap } from '../../../shared/sales/invoice.ts';
import type { QuoteGap } from '../../../shared/sales/quote.ts';
import { formatDay } from '../../lib/dates.ts';

export type DocumentGap = QuoteGap | InvoiceGap;

/** `rateChangesOn` is the day another VAT rate starts, for an invoice whose period goes across it. */
export function gapText(
  t: TFunction,
  gap: DocumentGap,
  language: string,
  rateChangesOn: string | null = null,
): string {
  return t(`sales.gaps.${gap}`, {
    date: rateChangesOn === null ? '' : formatDay(rateChangesOn, language),
  });
}

const ofTheCustomer: readonly DocumentGap[] = [
  'customerStreet',
  'customerPostalCode',
  'customerCity',
];

/** The gaps by the page that fills them: the document's own, and the customer's. */
export function gapsByPage<Gap extends DocumentGap>(
  gaps: readonly Gap[],
): { document: Gap[]; customer: Gap[] } {
  return {
    document: gaps.filter((gap) => !ofTheCustomer.includes(gap)),
    customer: gaps.filter((gap) => ofTheCustomer.includes(gap)),
  };
}
