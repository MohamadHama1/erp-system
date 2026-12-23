// What the board shows, and what a move does to it (SPEC-tasks §7, T40): three columns, each with
// its first tasks in the list's order (§6) and how many there are in all.
// - A card moves at once, before the server has answered, so its new place is worked out here, by the
//   same rules as the server's.
// - Nothing here changes a board: each function gives the next one, and keeps the columns that stay.
import {
  taskPageSize,
  taskPriorities,
  taskStatuses,
  type Task,
  type TaskListItem,
  type TaskPage,
  type TaskStatus,
} from '../../../shared/tasks/task.ts';
import type { Direction } from '../../lib/preferences.ts';

export interface Column {
  items: TaskListItem[];
  /** How many tasks there are, those not shown included. */
  total: number;
  /** How far down the server's list is known. A card that leaves takes the rest one place up. */
  seen: number;
}

export type Board = Record<TaskStatus, Column>;

/** The list's order: the soonest first, then the most pressing. Finished ones, the latest first. */
function compare(a: TaskListItem, b: TaskListItem): number {
  if (a.status === 'done') return Date.parse(b.doneAt ?? '') - Date.parse(a.doneAt ?? '') || 0;
  if (a.dueOn !== b.dueOn) {
    if (a.dueOn === null) return 1;
    if (b.dueOn === null) return -1;
    return a.dueOn < b.dueOn ? -1 : 1;
  }
  return taskPriorities.indexOf(b.priority) - taskPriorities.indexOf(a.priority);
}

function without({ items, total, seen }: Column, gone: ReadonlySet<string>): Column {
  const left = items.filter(({ id }) => !gone.has(id));
  const fewer = items.length - left.length;
  return { items: left, total: total - fewer, seen: Math.max(0, seen - fewer) };
}

/**
 * The board with this task in the column of its status, wherever it was before. Among those just as
 * pressing it's the last, or the nearest to where it once was (`at`).
 */
export function placed(board: Board, task: TaskListItem, at = Infinity): Board {
  const next = { ...board };
  for (const status of taskStatuses) {
    if (board[status].items.some(({ id }) => id === task.id)) {
      next[status] = without(board[status], new Set([task.id]));
    }
  }
  const column = next[task.status];
  const before = column.items.filter((other) => compare(other, task) < 0).length;
  const upTo = column.items.filter((other) => compare(other, task) <= 0).length;
  const place = Math.min(Math.max(at, before), upTo);
  next[task.status] = {
    ...column,
    items: [...column.items.slice(0, place), task, ...column.items.slice(place)],
    total: column.total + 1,
  };
  return next;
}

/** The task as it will be once it's moved. Whether it's late then is the server's to say. */
export function movedTo(task: TaskListItem, status: TaskStatus, now: string): TaskListItem {
  return status === 'done'
    ? { ...task, status, due: null, doneAt: now }
    : { ...task, status, doneAt: null };
}

/** A card of the task the server answered with. */
export function itemOf(task: Task): TaskListItem {
  const { id, title, project, assignee, dueOn, due, priority, status, doneAt } = task;
  return {
    id,
    title,
    project: project === null ? null : { id: project.id, name: project.name },
    assignee,
    dueOn,
    due,
    priority,
    status,
    doneAt,
  };
}

/** The pages that show at least as many again: the next, and the one before it if cards have left. */
export function pagesAfter({ seen }: Column): number[] {
  const first = Math.floor(seen / taskPageSize) + 1;
  return seen % taskPageSize === 0 ? [first] : [first, first + 1];
}

/** A column with these pages of its list as well. What it already had is there once. */
export function filled(column: Column | undefined, pages: readonly TaskPage[]): Column {
  const items = new Map(
    [column ?? { items: [] }, ...pages]
      .flatMap((given) => given.items)
      .map((task) => [task.id, task]),
  );
  const last = pages.at(-1);
  return {
    items: [...items.values()].sort(compare),
    total: last?.total ?? 0,
    seen: last === undefined ? 0 : (last.page - 1) * taskPageSize + last.items.length,
  };
}

/** The board with a column asked for again. What has come to it isn't in the others any more. */
export function refilled(board: Board, status: TaskStatus, column: Column): Board {
  const here = new Set(column.items.map(({ id }) => id));
  const next = { ...board, [status]: column };
  for (const other of taskStatuses) {
    if (other !== status && board[other].items.some(({ id }) => here.has(id))) {
      next[other] = without(board[other], here);
    }
  }
  return next;
}

/** The column on the side the arrow points to, as it's seen: mirrored in Arabic. */
export function columnBeside(from: TaskStatus, key: string, direction: Direction): TaskStatus {
  const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };
  const step = (steps[key] ?? 0) * (direction === 'rtl' ? -1 : 1);
  return taskStatuses[taskStatuses.indexOf(from) + step] ?? from;
}
