// What the quote list shows, in the address (SPEC-sales §14, §16, T42): the filters and the page, so
// a list can be bookmarked and the back button works. The search text is never part of it (LOG-2).
import {
  quoteSearchBody,
  type QuoteSearch,
  type ShownQuoteStatus,
} from '../../../shared/sales/quote.ts';

export type QuoteView = Omit<QuoteSearch, 'search'>;

export const everyQuote: QuoteView = { status: null, customerId: null, year: null, page: 1 };

const { status, customerId, year, page } = quoteSearchBody.shape;

/** Reads the address. Anything it doesn't know falls back to the plain list, never to an error. */
export function quoteViewOf(query: string): QuoteView {
  const params = new URLSearchParams(query);
  const number = (name: string) => Number(params.get(name) ?? Number.NaN);
  return {
    status: status.safeParse(params.get('status')).data ?? null,
    customerId: customerId.safeParse(params.get('customer')).data ?? null,
    year: year.safeParse(number('year')).data ?? null,
    page: page.safeParse(number('page')).data ?? 1,
  };
}

/** The address of a view, with only what differs from the plain list: '' or '?…'. */
export function quoteQueryOf(view: QuoteView): string {
  const params = new URLSearchParams();
  if (view.status !== null) params.set('status', view.status);
  if (view.customerId !== null) params.set('customer', view.customerId);
  if (view.year !== null) params.set('year', String(view.year));
  if (view.page > 1) params.set('page', String(view.page));
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/** Whether anything narrows the list, so an empty one means "none match" rather than "none yet". */
export function isNarrowed(view: QuoteView, search: string): boolean {
  return search !== '' || view.status !== null || view.customerId !== null || view.year !== null;
}

/** The years to choose from, newest first, and the one the address names even if it's empty. */
export function yearsOf(
  years: { from: number; to: number } | null | undefined,
  chosen: number | null,
): number[] {
  const all = new Set(chosen === null ? [] : [chosen]);
  if (years) for (let each = years.from; each <= years.to; each += 1) all.add(each);
  return [...all].sort((a, b) => b - a);
}

/** The filter's choices, in the order a quote goes through them. */
export const statusChoices: readonly ShownQuoteStatus[] = [
  'draft',
  'sent',
  'expired',
  'accepted',
  'rejected',
];
