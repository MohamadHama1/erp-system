// What the Leave tab lists, in the address (SPEC-staff §11, §13, T35): whose leave, its status and
// the page, so the back button works. The type of leave is never part of it (LOG-2).
import {
  leavePageSize,
  leaveStatuses,
  type LeavePage,
  type LeaveStatus,
} from '../../../shared/staff/leave.ts';

export interface LeaveView {
  whose: 'team' | 'mine';
  status: LeaveStatus | null;
  page: number;
}

/** Reads the address. Anything it doesn't know falls back to the plain list, never to an error. */
export function leaveViewOf(query: string): LeaveView {
  const params = new URLSearchParams(query);
  const page = Number(params.get('page') ?? '1');
  return {
    whose: params.get('view') === 'mine' ? 'mine' : 'team',
    status: leaveStatuses.find((status) => status === params.get('status')) ?? null,
    page: Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
  };
}

/** The address of a view, with only what differs from the plain list: '' or '?…'. */
export function leaveQueryOf({ whose, status, page }: LeaveView): string {
  const params = new URLSearchParams();
  if (whose === 'mine') params.set('view', 'mine');
  if (status !== null) params.set('status', status);
  if (page > 1) params.set('page', String(page));
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/**
 * The last page there is, when the reader is past it: it has gone, or never was. Only once the list
 * is the one for their page: until then its total belongs to what they came from.
 */
export function pageInstead(
  list: Pick<LeavePage, 'page' | 'total'>,
  page: number,
): number | undefined {
  const last = Math.max(1, Math.ceil(list.total / leavePageSize));
  return list.page === page && page > last ? last : undefined;
}
