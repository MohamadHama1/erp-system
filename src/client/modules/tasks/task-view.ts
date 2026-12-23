// What a task list shows, in the address (SPEC-tasks §6, T39): the filters and the page, so a list
// can be bookmarked or shared and the back button works. IDs and codes only, never a name (LOG-2).
// The same list is on the task page, where it opens on the reader's own open tasks, and on a
// project's page, where it's always that project's.
import type { ZodType } from 'zod';
import { taskListQuery, type TaskList } from '../../../shared/tasks/task.ts';

export type TaskView = TaskList;

/** The task page's list before anyone filters it. */
export const myTasks: TaskView = taskListQuery.parse({});

/** A project's own list before anyone filters it: everyone's open tasks. */
export const tasksOf = (projectId: string): TaskView => ({
  ...myTasks,
  assignee: 'anyone',
  project: projectId,
});

const fields = ['assignee', 'project', 'status', 'due', 'page'] as const;

/** Whether this list's project comes from the page it's on, so the address can't change it. */
const isFixed = (start: TaskView) => start.project !== myTasks.project;

/** Reads the address. Anything it doesn't know falls back to the plain list, never to an error. */
export function taskViewOf(query: string, start: TaskView): TaskView {
  const params = new URLSearchParams(query);
  const { shape } = taskListQuery;
  function read<T>(field: (typeof fields)[number], schema: ZodType<T>): T | undefined {
    const value = params.get(field);
    return value === null ? undefined : schema.safeParse(value).data;
  }
  return {
    assignee: read('assignee', shape.assignee) ?? start.assignee,
    project: isFixed(start) ? start.project : (read('project', shape.project) ?? start.project),
    status: read('status', shape.status) ?? start.status,
    due: read('due', shape.due) ?? start.due,
    page: read('page', shape.page) ?? start.page,
  };
}

/** The address of a view, with only what differs from the plain list: '' or '?…'. */
export function taskQueryOf(view: TaskView, start: TaskView): string {
  const params = new URLSearchParams();
  for (const field of fields) {
    if (view[field] !== start[field]) params.set(field, String(view[field]));
  }
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/** What the server is asked for: the whole view, so its own defaults never matter. */
export function askFor(view: TaskView): string {
  return new URLSearchParams(fields.map((field) => [field, String(view[field])])).toString();
}

/** Whether a filter is set, so an empty list means "none match" rather than "none". */
export function isNarrowed(view: TaskView, start: TaskView): boolean {
  return fields.some((field) => field !== 'page' && view[field] !== start[field]);
}
