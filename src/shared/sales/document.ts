// What quotes and invoices share (SPEC-sales §3, §5, §14, T43): the fields of a draft, the list's
// request, and what a form has to know about the company.
import { z } from 'zod';
import type { MissingField } from '../company/ready.ts';
import { optionalLines, optionalText } from '../fields.ts';
import type { InvoiceLanguage, IsoDate } from '../jurisdiction/types.ts';
import { lineBody, maxLines, type LineDetails } from './lines.ts';

export const documentLanguages = ['en', 'sv', 'de'] as const satisfies readonly InvoiceLanguage[];

export const maxReference = 100;
export const maxDocumentText = 2000;
/** Years a date can be in. A slip such as 0207 for 2027 is caught here. */
const firstDay = '2000-01-01';
export const lastDay = '2099-12-31';
export const documentPageSize = 50;

export const day = z.iso
  .date()
  .refine((text) => text >= firstDay && text <= lastDay, 'range')
  .transform((text) => text as IsoDate);

/** The `updatedAt` a change started from. */
export const version = z.iso.datetime();

export const documentFields = {
  customerId: z.uuid().nullable(),
  lines: z.array(lineBody).max(maxLines),
  reference: optionalText(maxReference),
  /** Printed under the lines. */
  text: optionalLines(maxDocumentText),
  language: z.enum(documentLanguages),
};

export const documentParams = z
  .object({ workspace: z.string().min(3).max(40), id: z.uuid() })
  .strict();

/** A page of a list, besides the status. */
export const searchFields = {
  search: z.string().normalize('NFC').trim().max(100),
  customerId: z.uuid().nullable(),
  /** The year it went out, or a draft was started. */
  year: z.int().min(2000).max(2100).nullable(),
  page: z.int().min(1).max(10_000),
};

export interface DocumentPage<Item> {
  items: Item[];
  total: number;
  page: number;
  /** The first and last year there are any from, or null without any. */
  years: { from: number; to: number } | null;
  /** The customer the list is narrowed to, by their name now, or null. */
  customer: { id: string; name: string } | null;
}

/** What the forms need to know about the company (`GET …/quotes/basis`): nothing secret. */
export interface SalesBasis {
  smallBusinessExempt: boolean;
  /** The day it is at the company. */
  today: IsoDate;
  /** The company's own payment terms, for a new invoice. */
  paymentTermsDays: number;
  /** What the company's page still has to say before a quote or an invoice can go out. */
  missing: { quotes: MissingField[]; invoices: MissingField[] };
}

export interface DocumentLine extends LineDetails {
  /** The rate in basis points, or null while the line has none that applies. */
  basisPoints: number | null;
  /** In öre or cents. Null when the document comes to more than it can hold. */
  net: number | null;
}
