// The quote form as typed (SPEC-sales §3, §4, §16, T42): what it shows while it's being filled in,
// and the body it sends. It's checked with the server's own schema, so a field says what's wrong
// before anything is sent.
// - Numbers stay as typed until they're needed: they're read in the reader's language (amounts.ts).
// - The totals are a preview by the server's own code (INP-4). They're never sent.
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type {
  CountryCode,
  InvoiceLanguage,
  VatRateId,
} from '../../../shared/jurisdiction/types.ts';
import type { Totals } from '../../../shared/jurisdiction/money.ts';
import { editableNumber, parseNumber } from '../../../shared/sales/amounts.ts';
import {
  maxQuantity,
  maxUnitPrice,
  totalsOf,
  type LineInput,
  type Unit,
  type VatContext,
} from '../../../shared/sales/lines.ts';
import {
  quoteBody,
  quoteGaps,
  validUntilFrom,
  type Quote,
  type QuoteGap,
  type QuoteInput,
  type SalesBasis,
} from '../../../shared/sales/quote.ts';
import type { ChosenCustomer } from '../customers/CustomerPicker.tsx';

export interface LineDraft {
  /** Names the line in the form while it moves about. It's never sent. */
  key: string;
  description: string;
  quantity: string;
  unit: Unit;
  unitPrice: string;
  vatRate: VatRateId | null;
  exemptReason: string;
}

export interface QuoteDraft {
  customer: ChosenCustomer | null;
  /** Typed in the customer field, but nobody chosen yet. */
  typedCustomer: string;
  lines: readonly LineDraft[];
  /** YYYY-MM-DD, or empty. */
  validUntil: string;
  reference: string;
  text: string;
  language: InvoiceLanguage;
}

/** What the form knows about the company and the reader. */
export interface QuoteContext {
  vat: VatContext;
  /** The language numbers are typed in. */
  locale: string;
}

export function contextOf(
  { smallBusinessExempt, today }: SalesBasis,
  country: CountryCode,
  locale: string,
): QuoteContext {
  return { vat: { country, smallBusinessExempt, on: today }, locale };
}

export function newLine(key: string): LineDraft {
  return {
    key,
    description: '',
    quantity: '1',
    unit: 'piece',
    unitPrice: '',
    vatRate: 'standard',
    exemptReason: '',
  };
}

/** A new quote: one empty line, valid for 30 days, in the country's language. */
export function emptyQuote({ vat }: QuoteContext): QuoteDraft {
  return {
    customer: null,
    typedCustomer: '',
    lines: [newLine('0')],
    validUntil: validUntilFrom(vat.on),
    reference: '',
    text: '',
    language: getJurisdiction(vat.country).language,
  };
}

export function draftOf(quote: Quote, locale: string): QuoteDraft {
  return {
    customer: quote.customer,
    typedCustomer: '',
    lines: quote.lines.map((line, index) => ({
      key: String(index),
      description: line.description,
      quantity: editableNumber(line.quantity, 3, locale),
      unit: line.unit,
      unitPrice: editableNumber(line.unitPrice, 2, locale),
      vatRate: line.vatRate,
      exemptReason: line.exemptReason ?? '',
    })),
    validUntil: quote.validUntil ?? '',
    reference: quote.reference ?? '',
    text: quote.text ?? '',
    language: quote.language,
  };
}

/** A line nobody has written in. It isn't saved. */
export const isBlank = (line: LineDraft): boolean =>
  [line.description, line.unitPrice, line.exemptReason].every((typed) => typed.trim() === '');

const writtenLines = (draft: QuoteDraft) => draft.lines.filter((line) => !isBlank(line));

/** Whether two drafts would save the same. */
export function sameDraft(a: QuoteDraft, b: QuoteDraft): boolean {
  const content = (draft: QuoteDraft) =>
    JSON.stringify({
      ...draft,
      customer: draft.customer?.id ?? null,
      lines: writtenLines(draft).map((line) => ({ ...line, key: '' })),
    });
  return content(a) === content(b);
}

/** The lines with one of them a step up (-1) or down (1). At either end it stays where it is. */
export function moved(
  lines: readonly LineDraft[],
  key: string,
  step: -1 | 1,
): readonly LineDraft[] {
  const from = lines.findIndex((line) => line.key === key);
  const line = lines[from];
  const other = lines[from + step];
  if (line === undefined || other === undefined) return lines;
  const next = [...lines];
  next[from] = other;
  next[from + step] = line;
  return next;
}

const quantityOf = (line: LineDraft, locale: string) => parseNumber(line.quantity, 3, locale);
const unitPriceOf = (line: LineDraft, locale: string) => parseNumber(line.unitPrice, 2, locale);

const inRange = (value: number, least: number, most: number) => value >= least && value <= most;

/** What's wrong with each field: the form's by name, and a line's as `<key>.<field>`. */
export type QuoteErrors = Partial<Record<string, string>>;
export const lineField = (key: string, field: string): string => `${key}.${field}`;

/** The body to send, or what's wrong with the fields, checked as the server will. */
export function checkQuote(
  draft: QuoteDraft,
  { vat, locale }: QuoteContext,
): { ok: true; body: QuoteInput } | { ok: false; errors: QuoteErrors } {
  const errors: QuoteErrors = {};
  // Saving would drop what was typed without a word.
  if (draft.customer === null && draft.typedCustomer.trim() !== '') errors['customerId'] = 'typed';

  const written = writtenLines(draft);
  const lines = written.map((line): LineInput => {
    const quantity = quantityOf(line, locale);
    const unitPrice = unitPriceOf(line, locale);
    if (quantity === undefined || !inRange(quantity, 1, maxQuantity)) {
      errors[lineField(line.key, 'quantity')] = 'number';
    }
    if (line.unitPrice.trim() === '') errors[lineField(line.key, 'unitPrice')] = 'missing';
    else if (unitPrice === undefined || !inRange(unitPrice, -maxUnitPrice, maxUnitPrice)) {
      errors[lineField(line.key, 'unitPrice')] = 'number';
    }
    if (!vat.smallBusinessExempt && line.vatRate === 'exempt' && line.exemptReason.trim() === '') {
      errors[lineField(line.key, 'exemptReason')] = 'missing';
    }
    return {
      description: line.description,
      quantity: quantity ?? 1,
      unit: line.unit,
      unitPrice: unitPrice ?? 0,
      vatRate: vat.smallBusinessExempt ? null : line.vatRate,
      exemptReason: line.exemptReason,
    };
  });
  const body: QuoteInput = {
    customerId: draft.customer?.id ?? null,
    lines,
    validUntil: draft.validUntil === '' ? null : draft.validUntil,
    reference: draft.reference,
    text: draft.text,
    language: draft.language,
  };

  const checked = quoteBody.safeParse(body);
  for (const { path, code, message } of checked.error?.issues ?? []) {
    const [field, index, part] = path;
    const line = field === 'lines' && typeof index === 'number' ? written[index] : undefined;
    const name = line === undefined ? String(field) : lineField(line.key, String(part));
    errors[name] ??= code === 'custom' ? message : code;
  }
  return Object.keys(errors).length === 0 ? { ok: true, body } : { ok: false, errors };
}

export interface QuotePreview {
  /** Each line's net by its key. One whose numbers can't be read isn't here. */
  nets: ReadonlyMap<string, number>;
  /** Undefined when it comes to more than a quote can hold. */
  totals: Totals | undefined;
  /** What it needs before it can be sent. */
  gaps: QuoteGap[];
}

/** What the lines come to so far. One whose numbers can't be read yet isn't counted. */
export function previewOf(draft: QuoteDraft, { vat, locale }: QuoteContext): QuotePreview {
  const counted = writtenLines(draft).flatMap((line) => {
    const quantity = quantityOf(line, locale);
    const unitPrice = unitPriceOf(line, locale);
    return quantity === undefined || unitPrice === undefined
      ? []
      : [{ key: line.key, quantity, unitPrice, vatRate: line.vatRate }];
  });
  const totals = totalsOf(counted, vat);
  const nets = new Map<string, number>();
  totals?.lineNets.forEach((net, index) => {
    const line = counted[index];
    if (line !== undefined) nets.set(line.key, net);
  });
  return {
    nets,
    totals,
    gaps: quoteGaps(
      { customer: draft.customer, lines: counted, validUntil: draft.validUntil || null },
      vat,
    ),
  };
}
