// What the customer list shows, in the address (SPEC-customers §4): the filters, sorting and page,
// so a list can be bookmarked and the back button works. The search text is never part of it.
import {
  customerKinds,
  customerSorts,
  maxTagLength,
  sortDirections,
  type CustomerKind,
  type CustomerSort,
  type SortDirection,
} from '../../../shared/customers/customer.ts';

export interface ListView {
  kind: CustomerKind | null;
  tag: string | null;
  archived: boolean;
  sort: CustomerSort;
  direction: SortDirection;
  page: number;
}

export const firstView: ListView = {
  kind: null,
  tag: null,
  archived: false,
  sort: 'name',
  direction: 'asc',
  page: 1,
};

/** The sort menu's choices, each a sorting and its direction. */
export const sortChoices = [
  'name-asc',
  'name-desc',
  'city-asc',
  'city-desc',
  'added-desc',
  'added-asc',
] as const satisfies readonly `${CustomerSort}-${SortDirection}`[];
export type SortChoice = (typeof sortChoices)[number];

export function sortingOf(choice: SortChoice): Pick<ListView, 'sort' | 'direction'> {
  const [sort, direction] = choice.split('-') as [CustomerSort, SortDirection];
  return { sort, direction };
}

const oneOf = <T extends string>(value: string | null, allowed: readonly T[]): T | undefined =>
  allowed.find((each) => each === value);

/** Reads the address. Anything it doesn't know falls back to the plain list, never to an error. */
export function viewOf(query: string): ListView {
  const params = new URLSearchParams(query);
  const tag = params.get('tag')?.trim() ?? '';
  const page = Number(params.get('page') ?? '1');
  return {
    kind: oneOf(params.get('kind'), customerKinds) ?? null,
    tag: tag === '' || tag.length > maxTagLength ? null : tag,
    archived: params.get('status') === 'archived',
    sort: oneOf(params.get('sort'), customerSorts) ?? firstView.sort,
    direction: oneOf(params.get('direction'), sortDirections) ?? firstView.direction,
    page: Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
  };
}

/** The address of a view, with only what differs from the plain list: '' or '?…'. */
export function queryOf(view: ListView): string {
  const params = new URLSearchParams();
  if (view.kind !== null) params.set('kind', view.kind);
  if (view.tag !== null) params.set('tag', view.tag);
  if (view.archived) params.set('status', 'archived');
  if (view.sort !== firstView.sort) params.set('sort', view.sort);
  if (view.direction !== firstView.direction) params.set('direction', view.direction);
  if (view.page > 1) params.set('page', String(view.page));
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/** Whether anything narrows the list. The archived list on its own doesn't count. */
export function isNarrowed(view: ListView, search: string): boolean {
  return view.kind !== null || view.tag !== null || search !== '';
}
