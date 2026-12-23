// What a task list shows, in the address (SPEC-tasks §6, T39): the filters and the page, so a list
// can be bookmarked or shared and the back button works. IDs and codes only, never a name (LOG-2).
// `view=board` shows the same tasks as a board (§7, T40). It has a column for each status and no
// pages. The status in its address is the column a phone shows, and what the list goes back to.
// The same list is on the task page, where it opens on the reader's own open tasks, and on a
// project's page, where it's always that project's.
import type { ZodType } from 'zod';
import { taskListQuery, type TaskList, type TaskStatus } from '../../../shared/tasks/task.ts';

export interface TaskView extends TaskList {
  layout: 'list' | 'board';
}

/** The task page's list before anyone filters it. */
export const myTasks: TaskView = { ...taskListQuery.parse({}), layout: 'list' };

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
  const layout = params.get('view') === 'board' ? 'board' : 'list';
  return {
    assignee: read('assignee', shape.assignee) ?? start.assignee,
    project: isFixed(start) ? start.project : (read('project', shape.project) ?? start.project),
    status: read('status', shape.status) ?? start.status,
    due: read('due', shape.due) ?? start.due,
    page: (layout === 'list' ? read('page', shape.page) : undefined) ?? start.page,
    layout,
  };
}

/** The address of a view, with only what differs from the plain list: '' or '?…'. */
export function taskQueryOf(view: TaskView, start: TaskView): string {
  const params = new URLSearchParams();
  for (const field of fields) {
    if (view[field] !== start[field]) params.set(field, String(view[field]));
  }
  if (view.layout === 'board') params.set('view', 'board');
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/** What the server is asked for: every filter, so its own defaults never matter. */
export function askFor(view: TaskList): string {
  return new URLSearchParams(fields.map((field) => [field, String(view[field])])).toString();
}

/** Whether a filter is set, so an empty list means "none match" rather than "none". */
export function isNarrowed(view: TaskView, start: TaskView): boolean {
  const filters = fields.filter(
    (field) => field !== 'page' && !(field === 'status' && view.layout === 'board'),
  );
  return filters.some((field) => view[field] !== start[field]);
}

/** The column of the board that a phone shows, which has room for one. */
export function columnOnPhone({ status }: TaskView): TaskStatus {
  return status === 'open' ? 'todo' : status;
}
