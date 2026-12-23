// What the project list shows, in the address (SPEC-tasks §13, T38): the status and the page, so a
// list can be bookmarked and the back button works.
import { projectStatuses, type ProjectStatus } from '../../../shared/tasks/project.ts';

export interface ProjectView {
  status: ProjectStatus;
  page: number;
}

/** Reads the address. Anything it doesn't know falls back to the plain list, never to an error. */
export function projectViewOf(query: string): ProjectView {
  const params = new URLSearchParams(query);
  const page = Number(params.get('page') ?? '1');
  return {
    status: projectStatuses.find((status) => status === params.get('status')) ?? 'active',
    page: Number.isInteger(page) && page >= 1 && page <= 9999 ? page : 1,
  };
}

/** The address of a view, with only what differs from the plain list: '' or '?…'. */
export function projectQueryOf({ status, page }: ProjectView): string {
  const params = new URLSearchParams();
  if (status !== 'active') params.set('status', status);
  if (page > 1) params.set('page', String(page));
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}
