// What the lists of quotes and invoices show, in the address (SPEC-sales §14, §16, T42, T43): the
// filters and the page, so a list can be bookmarked and the back button works. The search text is
// never part of it (LOG-2).
import { z } from 'zod';
import { searchFields, type DocumentPage } from '../../../shared/sales/document.ts';

export interface ListView<Status extends string = string> {
  status: Status | null;
  customerId: string | null;
  year: number | null;
  page: number;
}

/** The plain list. */
export const everything: ListView<never> = { status: null, customerId: null, year: null, page: 1 };

const { customerId, year, page } = searchFields;

/** Reads the address. Anything it doesn't know falls back to the plain list, never to an error. */
export function listViewOf<Status extends string>(
  query: string,
  statuses: readonly Status[],
): ListView<Status> {
  const params = new URLSearchParams(query);
  const number = (name: string) => Number(params.get(name) ?? Number.NaN);
  return {
    status: z.enum(statuses).safeParse(params.get('status')).data ?? null,
    customerId: customerId.safeParse(params.get('customer')).data ?? null,
    year: year.safeParse(number('year')).data ?? null,
    page: page.safeParse(number('page')).data ?? 1,
  };
}

/** The address of a view, with only what differs from the plain list: '' or '?…'. */
export function listQueryOf(view: ListView): string {
  const params = new URLSearchParams();
  if (view.status !== null) params.set('status', view.status);
  if (view.customerId !== null) params.set('customer', view.customerId);
  if (view.year !== null) params.set('year', String(view.year));
  if (view.page > 1) params.set('page', String(view.page));
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/** Whether anything narrows the list, so an empty one means "none match" rather than "none yet". */
export function isNarrowed(view: ListView, search: string): boolean {
  return search !== '' || view.status !== null || view.customerId !== null || view.year !== null;
}

/** The years to choose from, newest first, and the one the address names even if it's empty. */
export function yearsOf(
  years: DocumentPage<unknown>['years'] | undefined,
  chosen: number | null,
): number[] {
  const all = new Set(chosen === null ? [] : [chosen]);
  if (years) for (let each = years.from; each <= years.to; each += 1) all.add(each);
  return [...all].sort((a, b) => b - a);
}
