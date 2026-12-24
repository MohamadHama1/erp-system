// Quotes (SPEC-sales §3, §14, T42), shared by the browser and the server so both check the same
// shapes. The server has the final say (INP-1).
// - A draft can be incomplete: `quoteGaps` lists what's missing before it can be sent.
// - Nobody sends a total, a percentage, a number or a date of sending: the schemas are strict, and
//   the server works those out (INP-4).
import { z } from 'zod';
import type { MissingField } from '../company/ready.ts';
import { addDays } from '../days.ts';
import type { InvoiceLanguage, IsoDate } from '../jurisdiction/types.ts';
import type { Totals } from '../jurisdiction/money.ts';
import {
  day,
  documentFields,
  searchFields,
  version,
  type DocumentLine,
  type DocumentPage,
} from './document.ts';
import { lineGaps, type LineGap, type VatContext } from './lines.ts';
import type { Unprintable } from './printable.ts';
import type { PrintedBuyer, PrintedSeller } from './printed.ts';

/** What the database holds. "Expired" is worked out when it's shown, never stored. */
export const quoteStatuses = ['draft', 'sent', 'accepted', 'rejected'] as const;
export type QuoteStatus = (typeof quoteStatuses)[number];
export const shownQuoteStatuses = ['draft', 'sent', 'expired', 'accepted', 'rejected'] as const;
export type ShownQuoteStatus = (typeof shownQuoteStatuses)[number];

/** How long a quote is valid unless someone says otherwise. */
export const defaultValidDays = 30;

const fields = z.object({ ...documentFields, validUntil: day.nullable() }).strict();

/** A new draft (`POST …/quotes`). Who made it is the session's. */
export const quoteBody = fields;
export type QuoteInput = z.input<typeof fields>;
export type QuoteDetails = z.output<typeof fields>;

/** A changed draft (`PUT …/quotes/:id`), with the `updatedAt` the change started from. */
export const quoteSaveBody = fields.extend({ updatedAt: version }).strict();

/**
 * Sending (`POST …/quotes/:id/send`): the version and the total the person saw. The total is only
 * compared with the server's own. If they differ, nothing is sent.
 */
export const quoteSendBody = z.object({ updatedAt: version, total: z.int() }).strict();
export type QuoteSend = z.input<typeof quoteSendBody>;

/**
 * The customer's answer (`POST …/quotes/:id/answer`), from the status the page showed. An answer is
 * undone by going back to `sent`, and only from there can it be another.
 */
export const quoteAnswerBody = z
  .object({
    from: z.enum(['sent', 'accepted', 'rejected']),
    to: z.enum(['sent', 'accepted', 'rejected']),
  })
  .strict()
  .refine(({ from, to }) => (from === 'sent') !== (to === 'sent'), {
    path: ['to'],
    message: 'step',
  });
export type QuoteAnswer = z.input<typeof quoteAnswerBody>;

/**
 * A page of the list (`POST …/quotes/search`, §14). It's a POST because the text is often a
 * customer's name, which mustn't end up in an address or an access log (LOG-2).
 */
export const quoteSearchBody = z
  .object({ ...searchFields, status: z.enum(shownQuoteStatuses).nullable() })
  .strict();
export type QuoteSearch = z.output<typeof quoteSearchBody>;

/** One line of the list. */
export interface QuoteListItem {
  id: string;
  /** Null for a draft. */
  number: string | null;
  status: ShownQuoteStatus;
  /** As it's printed once it's sent. Null for a draft that has none yet. */
  customerName: string | null;
  reference: string | null;
  /** The day it was sent, or a draft was started. */
  datedOn: string;
  validUntil: string | null;
  /** In öre or cents. Null for a draft that comes to more than a quote can hold. */
  total: number | null;
}

export type QuotePage = DocumentPage<QuoteListItem>;

export type QuoteGap = 'customer' | 'customerArchived' | LineGap | 'validUntil' | 'validUntilPast';

/** One quote, as its page shows it: a draft as it would be printed now, a sent one as it was. */
export interface Quote {
  id: string;
  status: ShownQuoteStatus;
  number: string | null;
  /** The customer it's for, by their name now. Null without one, or once they were deleted. */
  customer: { id: string; name: string; archived: boolean } | null;
  /** The invoice made from it, a draft too, while there is one. */
  invoice: { id: string; number: string | null } | null;
  lines: DocumentLine[];
  validUntil: IsoDate | null;
  reference: string | null;
  text: string | null;
  language: InvoiceLanguage;
  /** The day it was sent. Null for a draft. */
  sentOn: IsoDate | null;
  /** The day the customer's answer was entered. */
  answeredOn: IsoDate | null;
  smallBusinessExempt: boolean;
  seller: PrintedSeller;
  buyer: PrintedBuyer | null;
  /** The notes the law asks for, in the document's language. */
  notes: string[];
  /** In öre or cents. Null for a draft that comes to more than a quote can hold. */
  totals: Omit<Totals, 'lineNets'> | null;
  /** What's missing before a draft can be sent. Empty for anything else. */
  missing: { quote: QuoteGap[]; company: MissingField[] };
  /** What a draft has that its PDF can't show, which stops it too. Empty for anything else. */
  unprintable: Unprintable[];
  createdBy: string | null;
  sentBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The status a quote shows on a day (§3). */
export function shownStatus(
  { status, validUntil }: { status: QuoteStatus; validUntil: string | null },
  today: IsoDate,
): ShownQuoteStatus {
  return status === 'sent' && validUntil !== null && validUntil < today ? 'expired' : status;
}

/** What a draft still needs before it can be sent, in the form's order. */
export function quoteGaps(
  quote: {
    customer: { archived: boolean } | null;
    lines: Parameters<typeof lineGaps>[0];
    validUntil: string | null;
  },
  context: VatContext,
): QuoteGap[] {
  const gaps: QuoteGap[] = [];
  if (quote.customer === null) gaps.push('customer');
  else if (quote.customer.archived) gaps.push('customerArchived');
  if (quote.validUntil === null) gaps.push('validUntil');
  else if (quote.validUntil < context.on) gaps.push('validUntilPast');
  gaps.push(...lineGaps(quote.lines, context));
  return gaps;
}

export const validUntilFrom = (today: IsoDate): IsoDate => addDays(today, defaultValidDays);
