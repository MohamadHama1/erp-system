// What the list of expenses shows, in the address (SPEC-finance §9, §14, T50): the filters as codes and
// IDs, and the page, so a list can be bookmarked and the back button works. The search text is never
// part of it (LOG-2).
import { z } from 'zod';
import {
  expenseFilters,
  expenseSearchBody,
  type ExpenseSearch,
} from '../../../shared/finance/expense.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';

export type ExpenseView = Omit<ExpenseSearch, 'search'>;

/** Nothing left out. */
export const everything: ExpenseView = { status: null, month: null, person: null, page: 1 };

/** Where the list opens: on what waits for whoever approves, and on their own for an Employee. */
export const startOf = (approves: boolean): ExpenseView =>
  approves ? { ...everything, status: 'waiting' } : everything;

/** Everyone starts somewhere else, so "every status" needs a word of its own. */
const everyStatus = 'all';
const statuses = z.enum([...expenseFilters, everyStatus]);
const { month, person, page } = expenseSearchBody.shape;

/** Reads the address. Anything it doesn't know falls back to where the list opens. */
export function expenseViewOf(query: string, approves: boolean): ExpenseView {
  const params = new URLSearchParams(query);
  const status = statuses.safeParse(params.get('status')).data;
  return {
    status: status === everyStatus ? null : (status ?? startOf(approves).status),
    month: month.safeParse(params.get('month')).data ?? null,
    person: person.safeParse(params.get('person')).data ?? null,
    page: page.safeParse(Number(params.get('page') ?? Number.NaN)).data ?? 1,
  };
}

/** The address of a view, with only what differs from where the list opens: '' or '?…'. */
export function expenseQueryOf(view: ExpenseView, approves: boolean): string {
  const params = new URLSearchParams();
  if (view.status !== startOf(approves).status) params.set('status', view.status ?? everyStatus);
  if (view.month !== null) params.set('month', view.month);
  if (view.person !== null) params.set('person', view.person);
  if (view.page > 1) params.set('page', String(view.page));
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/** Whether anything narrows the list, so an empty one means "none match" rather than "none yet". */
export const isNarrowed = (view: ExpenseView, search: string): boolean =>
  search !== '' || view.status !== null || view.month !== null || view.person !== null;

/** The months there can be expenses in, newest first, and the one the address names. */
export function monthsToChoose(today: IsoDate, earliest: IsoDate, chosen: string | null): string[] {
  const months: string[] = [];
  let [year, month] = today.split('-').map(Number) as [number, number];
  const monthOf = () => `${year}-${String(month).padStart(2, '0')}`;
  for (let each = monthOf(); each >= earliest.slice(0, 7); each = monthOf()) {
    months.push(each);
    month -= 1;
    if (month === 0) [year, month] = [year - 1, 12];
  }
  return chosen === null || months.includes(chosen) ? months : [...months, chosen];
}
