// What a draft still needs before it can go out, and what in it can't be printed, in words (SPEC-sales
// §3, §5, §9, §16).
import type { TFunction } from 'i18next';
import type { InvoiceGap } from '../../../shared/sales/invoice.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { unprintableIn, type Unprintable } from '../../../shared/sales/printable.ts';
import type { QuoteGap } from '../../../shared/sales/quote.ts';
import { formatDay } from '../../lib/dates.ts';
import { fieldLabel } from '../company/labels.ts';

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

/** What a field of the form says about its text while someone types, if a PDF can't show it all. */
export function unprintableHere(t: TFunction, text: string): string | undefined {
  const characters = unprintableIn(text);
  return characters === '' ? undefined : t('sales.unprintable.here', { characters });
}

/** One field with characters a PDF can't show (§9), and those: `Line 2, description: 🎨`. */
export function unprintableText(
  t: TFunction,
  found: Unprintable,
  { country, language }: { country: CountryCode; language: string },
): string {
  return t('sales.unprintable.item', {
    field: fieldOf(t, found, { country, language }),
    characters: found.characters,
  });
}

function fieldOf(
  t: TFunction,
  found: Unprintable,
  { country, language }: { country: CountryCode; language: string },
): string {
  if (found.on === 'company') return fieldLabel(t, country, found.field);
  if (found.on === 'customer') return t(`customers.form.${found.field}`);
  if (!('line' in found)) return t(`sales.form.${found.field}`);
  return t('sales.unprintable.inLine', {
    line: t('sales.lines.line', { number: new Intl.NumberFormat(language).format(found.line) }),
    field: t(`sales.lines.${found.field === 'description' ? 'description' : 'reason'}`),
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
