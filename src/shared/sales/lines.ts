// The lines of a quote, and of an invoice from T43 (SPEC-sales §4, T42), shared by the browser and
// the server so both check the same limits and work out the same totals. The server has the final
// say, and never reads a total from the browser (INP-1, INP-4).
// - Quantities are whole thousandths (7.5 hours is 7500) and prices whole öre or cents.
// - A line names its VAT rate, never a percentage: `jurisdiction` says what the rate is on a day.
import { z } from 'zod';
import { optionalText, requiredLines } from '../fields.ts';
import { getJurisdiction } from '../jurisdiction/index.ts';
import { calculateTotals, type Totals } from '../jurisdiction/money.ts';
import type { CountryCode, IsoDate, VatRate, VatRateId } from '../jurisdiction/types.ts';

/** A fixed list, so a document can print each in its own language. */
export const units = [
  'piece',
  'hour',
  'day',
  'week',
  'month',
  'km',
  'm',
  'm2',
  'kg',
  'litre',
  'flat',
] as const;
export type Unit = (typeof units)[number];

export const vatRateIds = [
  'standard',
  'reduced',
  'reduced-low',
  'food',
  'exempt',
] as const satisfies readonly VatRateId[];

export const maxLines = 100;
export const maxLineDescription = 500;
export const maxExemptReason = 200;
/** 99,999.999, in thousandths. */
export const maxQuantity = 99_999_999;
/** 9,999,999.99, in öre or cents. Below zero it's a discount. */
export const maxUnitPrice = 999_999_999;
/** 999,999,999.99, in öre or cents: the most a document can come to. */
export const maxTotal = 99_999_999_999;

export const lineBody = z
  .object({
    description: requiredLines(maxLineDescription),
    quantity: z.int().min(1).max(maxQuantity),
    unit: z.enum(units),
    unitPrice: z.int().min(-maxUnitPrice).max(maxUnitPrice),
    /** Null only with the small-business exemption, where no line has a rate. */
    vatRate: z.enum(vatRateIds).nullable(),
    /** Why there's no VAT on it, such as the paragraph that exempts it. */
    exemptReason: optionalText(maxExemptReason),
  })
  .strict()
  .refine((line) => line.vatRate !== 'exempt' || line.exemptReason !== null, {
    path: ['exemptReason'],
    message: 'missing',
  })
  .transform((line) => ({
    ...line,
    exemptReason: line.vatRate === 'exempt' ? line.exemptReason : null,
  }));
export type LineInput = z.input<typeof lineBody>;
export type LineDetails = z.output<typeof lineBody>;

/** What decides a document's VAT: whose it is, and the day its rates are taken from. */
export interface VatContext {
  readonly country: CountryCode;
  readonly smallBusinessExempt: boolean;
  readonly on: IsoDate;
}

/** The rates to choose from on that day. */
export function ratesFor({ country, on }: Pick<VatContext, 'country' | 'on'>): VatRate[] {
  return getJurisdiction(country).vat.rates(on);
}

/**
 * The rate of a line in basis points: 0 with the exemption, and null when the line has no rate that
 * the country knows on that day.
 */
export function basisPointsOf(
  { vatRate }: Pick<LineDetails, 'vatRate'>,
  { country, smallBusinessExempt, on }: VatContext,
): number | null {
  if (smallBusinessExempt) return 0;
  if (vatRate === null) return null;
  return getJurisdiction(country).vat.rate(vatRate, on)?.basisPoints ?? null;
}

type Counted = Pick<LineDetails, 'quantity' | 'unitPrice' | 'vatRate'>;

/**
 * The totals of a document's lines, or undefined when they come to more than a document can hold. A
 * line without a rate counts without VAT: nothing with such a line can be sent.
 */
export function totalsOf(lines: readonly Counted[], context: VatContext): Totals | undefined {
  let totals;
  try {
    totals = calculateTotals(
      lines.map((line) => ({
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        basisPoints: basisPointsOf(line, context) ?? 0,
      })),
      { smallBusinessExempt: context.smallBusinessExempt },
    );
  } catch (error) {
    // Too large to add up exactly.
    if (error instanceof RangeError) return undefined;
    throw error;
  }
  const largest = Math.max(
    Math.abs(totals.total),
    ...totals.perRate.map((rate) => Math.abs(rate.net)),
  );
  return largest > maxTotal ? undefined : totals;
}

/** What's still wrong with the lines before a document can go out (§3, §4). */
export type LineGap = 'lines' | 'vatRates' | 'rateBelowZero' | 'total';

export function lineGaps(lines: readonly Counted[], context: VatContext): LineGap[] {
  if (lines.length === 0) return ['lines'];
  const gaps: LineGap[] = [];
  if (lines.some((line) => basisPointsOf(line, context) === null)) gaps.push('vatRates');
  const totals = totalsOf(lines, context);
  if (totals === undefined || totals.total <= 0) gaps.push('total');
  else if (totals.perRate.some((rate) => rate.net < 0)) gaps.push('rateBelowZero');
  return gaps;
}
