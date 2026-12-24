// The quote form as typed (SPEC-sales §3, §16, T42): what it adds to what every document has
// (document-draft.ts), which is how long it's valid.
import { quoteBody, quoteGaps, validUntilFrom } from '../../../shared/sales/quote.ts';
import type { Quote, QuoteGap, QuoteInput } from '../../../shared/sales/quote.ts';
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

export interface QuoteDraft extends DocumentDraft {
  /** YYYY-MM-DD, or empty. */
  validUntil: string;
}

/** A new quote: valid for 30 days. */
export function emptyQuote(context: DocumentContext): QuoteDraft {
  return { ...emptyDocument(context), validUntil: validUntilFrom(context.vat.on) };
}

export function quoteDraftOf(quote: Quote, locale: string): QuoteDraft {
  return { ...documentDraftOf(quote, locale), validUntil: quote.validUntil ?? '' };
}

export function checkQuote(draft: QuoteDraft, context: DocumentContext): Checked<QuoteInput> {
  return checkDocument(draft, context, quoteBody, (shared) => ({
    ...shared,
    validUntil: draft.validUntil === '' ? null : draft.validUntil,
  }));
}

/** What it comes to so far, and what it needs before it can be sent. */
export function previewQuote(
  draft: QuoteDraft,
  { vat, locale }: DocumentContext,
): LinesPreview & { gaps: QuoteGap[] } {
  const lines = countedLines(draft, locale);
  const { customer, validUntil } = draft;
  return {
    ...previewLines(lines, vat),
    gaps: quoteGaps({ customer, lines, validUntil: validUntil || null }, vat),
  };
}
