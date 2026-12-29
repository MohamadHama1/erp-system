// A customer's history (SPEC-insights §6, T55): one timeline of their quotes, invoices, appointments and
// notes, the newest first, 20 at a time. Each module gives its own part, and this puts them in order and
// says where the next page starts.
// - Appointments and notes have a time. Quotes and invoices only have a day, so they come after
//   everything else on it, and among themselves the one whose draft was started last comes first: a
//   quote, the invoice made from it and its cancellation can all have the same day.
// - The page mark in the address has a day, a time and an ID, and nothing about the customer (LOG-2).
import { z } from 'zod';
import { addDays, dayIn } from '../days.ts';
import type { IsoDate } from '../jurisdiction/types.ts';
import type { ShownInvoiceStatus } from '../sales/invoice.ts';
import type { ShownQuoteStatus } from '../sales/quote.ts';
import { momentAt } from '../time-zone.ts';

/** Entries on a page. */
export const historyPageSize = 20;
/** The most appointments that are still to come it lists (§6). */
export const comingUpSize = 10;
/** How much of a note is in it, in characters. */
export const maxBeginning = 200;

export interface HistoryAppointment {
  readonly kind: 'appointment';
  readonly id: string;
  /** On the company's clock, `2026-12-27T09:00`. */
  readonly from: string;
  readonly to: string;
  readonly title: string;
  /** Who was there, by their names now. */
  readonly people: readonly string[];
}

export type HistoryEntry =
  | HistoryAppointment
  | {
      readonly kind: 'note';
      readonly id: string;
      /** When it was written, on the company's clock. */
      readonly at: string;
      /** The beginning of it. */
      readonly text: string;
      /** Null once they were deleted. */
      readonly author: string | null;
    }
  | {
      readonly kind: 'quote';
      readonly id: string;
      /** The day it was sent. */
      readonly day: string;
      readonly number: string;
      readonly status: ShownQuoteStatus;
      /** In öre or cents, incl. VAT, as on the document. */
      readonly total: number;
    }
  | {
      readonly kind: 'invoice';
      readonly id: string;
      /** The day it was issued. */
      readonly day: string;
      readonly number: string;
      readonly status: ShownInvoiceStatus;
      /** The day it was paid, while it stands as paid. */
      readonly paidOn: string | null;
      readonly total: number;
    }
  | {
      readonly kind: 'cancellation';
      readonly id: string;
      readonly day: string;
      readonly number: string;
      readonly status: ShownInvoiceStatus;
      /** The number of the invoice it cancels. */
      readonly cancels: string | null;
      readonly total: number;
    };

export interface HistoryPage {
  readonly entries: readonly HistoryEntry[];
  /** The mark to ask for the older ones with, or null when that was all. */
  readonly next: string | null;
}

/** An Employee's has no quotes and invoices, and nothing says that there are any (ADM-1). */
export interface CustomerHistory extends HistoryPage {
  /** The company's, whose clock the times are on. */
  readonly timeZone: string;
  /** Appointments that haven't started, the next one first. On the first page only. */
  readonly comingUp?: {
    /** All of them, also those that aren't listed. */
    readonly total: number;
    readonly items: readonly HistoryAppointment[];
  };
}

/** Where something stands in the timeline. */
export interface Place {
  /** The day at the company. */
  readonly day: IsoDate;
  /** Whether it has a time, or only a day. */
  readonly timed: boolean;
  /** When it happened, in ms. For what only has a day: when it was made. */
  readonly at: number;
  readonly id: string;
}

export interface Placed {
  readonly place: Place;
  readonly entry: HistoryEntry;
}

const newestFirst = ({ place: a }: Placed, { place: b }: Placed): number => {
  if (a.day !== b.day) return a.day < b.day ? 1 : -1;
  if (a.timed !== b.timed) return a.timed ? -1 : 1;
  if (a.at !== b.at) return b.at - a.at;
  return a.id < b.id ? 1 : -1;
};

/**
 * One page out of what the sources found. Each gives one more than fits on it, where it has that many,
 * so it's sure to be the newest of all of them, and to know whether there's more.
 */
export function timelinePage(found: readonly Placed[], size = historyPageSize): HistoryPage {
  const all = found.toSorted(newestFirst);
  const shown = all.slice(0, size);
  const last = shown.at(-1);
  return {
    entries: shown.map(({ entry }) => entry),
    next: last !== undefined && all.length > size ? markOf(last.place) : null,
  };
}

export const markOf = ({ day, timed, at, id }: Place): string =>
  `${day}.${timed ? 'time' : 'day'}.${at}.${id}`;

const mark = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}\.(?:time|day)\.\d{1,13}\.[0-9a-f-]{36}$/)
  .transform((text): Place => {
    const [day, kind, at, id] = text.split('.') as [IsoDate, string, string, string];
    return { day, timed: kind === 'time', at: Number(at), id };
  })
  .refine(
    ({ day }) => z.iso.date().safeParse(day).success && day >= '2000-01-01' && day <= '2099-12-31',
    'range',
  );

/** `GET …/customers/:id/history`: a page mark, or nothing for the newest. */
export const historyQuery = z.strictObject({ before: mark.optional() });

/** Before a moment, or at that moment with a lower ID. An empty ID leaves only what's before it. */
export interface MomentStart {
  readonly at: Date;
  readonly id: string;
}

/** Before a day, or on that day and before the moment it was made. */
export interface DocumentStart extends MomentStart {
  readonly day: IsoDate;
}

/** Where each kind of source goes on. */
export interface Starts {
  readonly moment: MomentStart;
  readonly document: DocumentStart;
}

const allBefore = (day: IsoDate): DocumentStart => ({ day, at: new Date(0), id: '' });

/** Everything up to now: what hasn't started yet isn't history. */
export const startNow = (now: Date, timeZone: string): Starts => ({
  moment: { at: new Date(now.getTime() + 1), id: '' },
  document: allBefore(addDays(dayIn(timeZone, now), 1)),
});

/** What comes after an entry. */
export function startAfter({ day, timed, at, id }: Place, timeZone: string): Starts {
  const own = { at: new Date(at), id };
  if (timed) return { moment: own, document: allBefore(addDays(day, 1)) };
  const midnight = momentAt(timeZone, `${day}T00:00`);
  if (midnight === undefined) throw new Error(`${day} has no midnight in ${timeZone}`);
  return { moment: { at: midnight, id: '' }, document: { day, ...own } };
}

/** What the timeline shows of a note: its beginning, on one line, cut after a whole word. */
export function beginningOf(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= maxBeginning) return line;
  let cut = '';
  for (const character of line) {
    if (cut.length + character.length > maxBeginning) break;
    cut += character;
  }
  // Only back to a space that's near the end: some texts have hardly any.
  const space = line.charAt(cut.length) === ' ' ? cut.length : cut.lastIndexOf(' ');
  return `${(space > maxBeginning / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
