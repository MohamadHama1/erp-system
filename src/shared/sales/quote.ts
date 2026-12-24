// Quotes (SPEC-sales §3, §14, T42), shared by the browser and the server so both check the same
// shapes. The server has the final say (INP-1).
// - A draft can be incomplete: `quoteGaps` lists what's missing before it can be sent.
// - Nobody sends a total, a percentage, a number or a date of sending: the schemas are strict, and
//   the server works those out (INP-4).
import { z } from 'zod';
import type { MissingField } from '../company/ready.ts';
import { addDays } from '../days.ts';
import { optionalLines, optionalText } from '../fields.ts';
import type { InvoiceLanguage, IsoDate } from '../jurisdiction/types.ts';
import type { Totals } from '../jurisdiction/money.ts';
import {
  lineBody,
  lineGaps,
  maxLines,
  type LineDetails,
  type LineGap,
  type VatContext,
} from './lines.ts';
import type { PrintedBuyer, PrintedSeller } from './printed.ts';

/** What the database holds. "Expired" is worked out when it's shown, never stored. */
export const quoteStatuses = ['draft', 'sent', 'accepted', 'rejected'] as const;
export type QuoteStatus = (typeof quoteStatuses)[number];
export const shownQuoteStatuses = ['draft', 'sent', 'expired', 'accepted', 'rejected'] as const;
export type ShownQuoteStatus = (typeof shownQuoteStatuses)[number];

export const documentLanguages = ['en', 'sv', 'de'] as const satisfies readonly InvoiceLanguage[];

export const maxReference = 100;
export const maxDocumentText = 2000;
/** How long a quote is valid unless someone says otherwise. */
export const defaultValidDays = 30;
/** Years a date can be in. A slip such as 0207 for 2027 is caught here. */
export const lastValidUntil = '2099-12-31';
export const quotePageSize = 50;

const day = z.iso
  .date()
  .refine((text) => text >= '2000-01-01' && text <= lastValidUntil, 'range')
  .transform((text) => text as IsoDate);

const fields = z
  .object({
    customerId: z.uuid().nullable(),
    lines: z.array(lineBody).max(maxLines),
    validUntil: day.nullable(),
    reference: optionalText(maxReference),
    /** Printed under the lines. */
    text: optionalLines(maxDocumentText),
    language: z.enum(documentLanguages),
  })
  .strict();

/** A new draft (`POST …/quotes`). Who made it is the session's. */
export const quoteBody = fields;
export type QuoteInput = z.input<typeof fields>;
export type QuoteDetails = z.output<typeof fields>;

const version = z.iso.datetime();

/** A changed draft (`PUT …/quotes/:id`), with the `updatedAt` the change started from. */
export const quoteSaveBody = fields.extend({ updatedAt: version }).strict();
export type QuoteSave = z.input<typeof quoteSaveBody>;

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

export const quoteParams = z
  .object({ workspace: z.string().min(3).max(40), id: z.uuid() })
  .strict();

/**
 * A page of the list (`POST …/quotes/search`, §14). It's a POST because the text is often a
 * customer's name, which mustn't end up in an address or an access log (LOG-2).
 */
export const quoteSearchBody = z
  .object({
    search: z.string().normalize('NFC').trim().max(100),
    status: z.enum(shownQuoteStatuses).nullable(),
    customerId: z.uuid().nullable(),
    /** The year it was sent, or a draft was started. */
    year: z.int().min(2000).max(2100).nullable(),
    page: z.int().min(1).max(10_000),
  })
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

export interface QuotePage {
  items: QuoteListItem[];
  total: number;
  page: number;
  /** The first and last year there are quotes from, or null without any. */
  years: { from: number; to: number } | null;
  /** The customer the list is narrowed to, by their name now, or null. */
  customer: { id: string; name: string } | null;
}

/** What the form needs to know about the company (`GET …/quotes/basis`): nothing secret. */
export interface SalesBasis {
  smallBusinessExempt: boolean;
  /** The day it is at the company. */
  today: IsoDate;
  /** What the company's page still has to say before a quote can be sent. */
  missing: MissingField[];
}

export interface QuoteLine extends LineDetails {
  /** The rate in basis points, or null while the line has none that applies. */
  basisPoints: number | null;
  /** In öre or cents. Null when the quote comes to more than it can hold. */
  net: number | null;
}

export type QuoteGap = 'customer' | 'customerArchived' | LineGap | 'validUntil' | 'validUntilPast';

/** One quote, as its page shows it: a draft as it would be printed now, a sent one as it was. */
export interface Quote {
  id: string;
  status: ShownQuoteStatus;
  number: string | null;
  /** The customer it's for, by their name now. Null without one, or once they were deleted. */
  customer: { id: string; name: string; archived: boolean } | null;
  lines: QuoteLine[];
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
