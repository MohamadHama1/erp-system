// What the forms of a quote and an invoice share (SPEC-sales §3 to §5, §16, T43): the customer, the
// lines and the rest as typed, what they come to, and what's wrong with them. It's checked with the
// server's own schema, so a field says what's wrong before anything is sent.
// - Numbers stay as typed until they're needed: they're read in the reader's language (amounts.ts).
// - The totals are a preview by the server's own code (INP-4). They're never sent.
import type { ZodError } from 'zod';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { Totals } from '../../../shared/jurisdiction/money.ts';
import type {
  CountryCode,
  InvoiceLanguage,
  VatRateId,
} from '../../../shared/jurisdiction/types.ts';
import { editableNumber, parseNumber } from '../../../shared/sales/amounts.ts';
import type { DocumentLine, SalesBasis } from '../../../shared/sales/document.ts';
import {
  maxQuantity,
  maxUnitPrice,
  totalsOf,
  type LineInput,
  type Unit,
  type VatContext,
} from '../../../shared/sales/lines.ts';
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

export interface DocumentDraft {
  customer: ChosenCustomer | null;
  /** Typed in the customer field, but nobody chosen yet. */
  typedCustomer: string;
  lines: readonly LineDraft[];
  reference: string;
  text: string;
  language: InvoiceLanguage;
}

/** What the forms know about the company and the reader. */
export interface DocumentContext {
  /** The company's VAT today. */
  vat: VatContext;
  /** The language numbers are typed in. */
  locale: string;
}

export function contextOf(
  { smallBusinessExempt, today }: SalesBasis,
  country: CountryCode,
  locale: string,
): DocumentContext {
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

/** A new document: one empty line, in the country's language. */
export function emptyDocument({ vat }: DocumentContext): DocumentDraft {
  return {
    customer: null,
    typedCustomer: '',
    lines: [newLine('0')],
    reference: '',
    text: '',
    language: getJurisdiction(vat.country).language,
  };
}

/** What a saved draft of either kind has in common. */
interface SavedDraft {
  customer: ChosenCustomer | null;
  lines: readonly DocumentLine[];
  reference: string | null;
  text: string | null;
  language: InvoiceLanguage;
}

export function documentDraftOf(saved: SavedDraft, locale: string): DocumentDraft {
  return {
    customer: saved.customer,
    typedCustomer: '',
    lines: saved.lines.map((line, index) => ({
      key: String(index),
      description: line.description,
      quantity: editableNumber(line.quantity, 3, locale),
      unit: line.unit,
      unitPrice: editableNumber(line.unitPrice, 2, locale),
      vatRate: line.vatRate,
      exemptReason: line.exemptReason ?? '',
    })),
    reference: saved.reference ?? '',
    text: saved.text ?? '',
    language: saved.language,
  };
}

/** A line nobody has written in. It isn't saved. */
export const isBlank = (line: LineDraft): boolean =>
  [line.description, line.unitPrice, line.exemptReason].every((typed) => typed.trim() === '');

const writtenLines = ({ lines }: DocumentDraft) => lines.filter((line) => !isBlank(line));

/** Whether two drafts would save the same. */
export function sameDraft<Draft extends DocumentDraft>(a: Draft, b: Draft): boolean {
  const content = (draft: Draft) =>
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
export type DraftErrors = Partial<Record<string, string>>;
export const lineField = (key: string, field: string): string => `${key}.${field}`;

export type Checked<Body> = { ok: true; body: Body } | { ok: false; errors: DraftErrors };

/** The fields both kinds send. */
export interface DocumentInput {
  customerId: string | null;
  lines: LineInput[];
  reference: string | null;
  text: string | null;
  language: InvoiceLanguage;
}

/**
 * The body to send, or what's wrong with the fields, checked as the server will. `bodyOf` adds the
 * kind's own fields, and `schema` is the server's for that kind.
 */
export function checkDocument<Draft extends DocumentDraft, Body extends DocumentInput>(
  draft: Draft,
  { vat, locale }: DocumentContext,
  schema: { safeParse: (body: Body) => { error?: ZodError | undefined } },
  bodyOf: (shared: DocumentInput) => Body,
  ownErrors: DraftErrors = {},
): Checked<Body> {
  const errors: DraftErrors = { ...ownErrors };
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
  const body = bodyOf({
    customerId: draft.customer?.id ?? null,
    lines,
    reference: draft.reference,
    text: draft.text,
    language: draft.language,
  });

  for (const { path, code, message } of schema.safeParse(body).error?.issues ?? []) {
    const [field, index, part] = path;
    const line = field === 'lines' && typeof index === 'number' ? written[index] : undefined;
    const name = line === undefined ? String(field) : lineField(line.key, String(part));
    errors[name] ??= code === 'custom' ? message : code;
  }
  return Object.keys(errors).length === 0 ? { ok: true, body } : { ok: false, errors };
}

/** A line whose numbers can be read. */
export type CountedLine = {
  key: string;
  quantity: number;
  unitPrice: number;
  vatRate: VatRateId | null;
};

/** The lines so far. One whose numbers can't be read yet isn't counted. */
export function countedLines(draft: DocumentDraft, locale: string): CountedLine[] {
  return writtenLines(draft).flatMap((line) => {
    const quantity = quantityOf(line, locale);
    const unitPrice = unitPriceOf(line, locale);
    return quantity === undefined || unitPrice === undefined
      ? []
      : [{ key: line.key, quantity, unitPrice, vatRate: line.vatRate }];
  });
}

export interface LinesPreview {
  /** Whose rates were used: the company's, on the day that counts. */
  vat: VatContext;
  /** Each line's net by its key. One whose numbers can't be read isn't here. */
  nets: ReadonlyMap<string, number>;
  /** Undefined when it comes to more than a document can hold. */
  totals: Totals | undefined;
}

/** What the lines come to so far. */
export function previewLines(counted: readonly CountedLine[], vat: VatContext): LinesPreview {
  const totals = totalsOf(counted, vat);
  const nets = new Map<string, number>();
  totals?.lineNets.forEach((net, index) => {
    const line = counted[index];
    if (line !== undefined) nets.set(line.key, net);
  });
  return { vat, nets, totals };
}
