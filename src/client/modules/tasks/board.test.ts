import { describe, expect, it } from 'vitest';
import {
  taskStatuses,
  type Task,
  type TaskListItem,
  type TaskPage,
  type TaskStatus,
} from '../../../shared/tasks/task.ts';
import {
  columnBeside,
  filled,
  itemOf,
  movedTo,
  pagesAfter,
  placed,
  refilled,
  type Board,
  type Column,
} from './board.ts';

const at = '2026-12-23T09:00:00.000Z';

function task(id: string, given: Partial<TaskListItem> = {}): TaskListItem {
  return {
    id,
    title: `Task ${id}`,
    project: null,
    assignee: null,
    dueOn: null,
    due: null,
    priority: 'normal',
    status: 'todo',
    doneAt: null,
    ...given,
  };
}

function column(items: TaskListItem[], total = items.length): Column {
  return { items, total, seen: items.length };
}

const board = (given: Partial<Board>): Board => ({
  todo: column([]),
  in_progress: column([]),
  done: column([]),
  ...given,
});

const ids = ({ items }: Column) => items.map(({ id }) => id);

/** Every card on the board, by column, and what each column says it holds. */
const shown = (now: Board) =>
  Object.fromEntries(
    taskStatuses.map((status) => [status, [...ids(now[status]), now[status].total]]),
  );

describe('moving a card (§7)', () => {
  it('takes it out of one column and into the other, counts included', () => {
    const boiler = task('boiler');
    const before = board({ todo: column([boiler, task('van')], 70), done: column([], 0) });
    const after = placed(before, movedTo(boiler, 'in_progress', at));
    expect(shown(after)).toEqual({ todo: ['van', 69], in_progress: ['boiler', 1], done: [0] });
    // The board it started from is as it was, so nothing else on the page changes with it.
    expect(shown(before)).toEqual({ todo: ['boiler', 'van', 70], in_progress: [0], done: [0] });
    expect(after.done).toBe(before.done);
  });

  it('puts it where the list would: by due date, then priority, without a date last', () => {
    const others = [
      task('late', { dueOn: '2026-12-01' }),
      task('soon', { dueOn: '2026-12-24', priority: 'high' }),
      task('soon too', { dueOn: '2026-12-24', priority: 'low' }),
      task('some day, urgent', { priority: 'urgent' }),
      task('some day'),
    ].map((one): TaskListItem => ({ ...one, status: 'in_progress' }));
    const before = board({ in_progress: column(others) });
    const place = (given: Partial<TaskListItem>) =>
      ids(placed(before, task('new', { ...given, status: 'in_progress' })).in_progress).indexOf(
        'new',
      );
    expect(place({ dueOn: '2026-11-30' })).toBe(0);
    expect(place({ dueOn: '2026-12-24', priority: 'urgent' })).toBe(1);
    expect(place({ dueOn: '2026-12-24', priority: 'normal' })).toBe(2);
    expect(place({ dueOn: '2027-02-01', priority: 'low' })).toBe(3);
    expect(place({ priority: 'high' })).toBe(4);
    // After those that are just as pressing.
    expect(place({ priority: 'urgent' })).toBe(4);
    expect(place({ priority: 'low' })).toBe(5);
  });

  it('puts one that’s just finished on top, and no longer calls it late', () => {
    const before = board({
      todo: column([task('boiler', { dueOn: '2020-02-03', due: 'overdue' })]),
      done: column([task('van', { status: 'done', doneAt: '2026-12-22T09:00:00.000Z' })]),
    });
    const [boiler] = before.todo.items;
    if (boiler === undefined) throw new Error('no boiler');
    const after = placed(before, movedTo(boiler, 'done', at));
    expect(ids(after.done)).toEqual(['boiler', 'van']);
    expect(after.done.items[0]).toMatchObject({ status: 'done', doneAt: at, due: null });
    // Reopened, it isn't finished any more.
    expect(movedTo(after.done.items[0] ?? boiler, 'todo', at)).toMatchObject({
      status: 'todo',
      doneAt: null,
    });
  });

  it('goes back to its own place, though others are just as pressing', () => {
    const list = ['first', 'second', 'third'].map((id) => task(id));
    const before = board({ todo: column([task('soon', { dueOn: '2026-12-24' }), ...list]) });
    const [, first, second] = before.todo.items;
    if (first === undefined || second === undefined) throw new Error('no second one');
    const away = placed(before, movedTo(second, 'done', at));
    expect(ids(placed(away, second, 2).todo)).toEqual(ids(before.todo));
    // Nobody knows its place by number once others have moved, so the order comes first.
    expect(ids(placed(away, second, 0).todo)).toEqual(['soon', 'second', 'first', 'third']);
    const fewer = placed(away, movedTo(first, 'done', at));
    expect(ids(placed(fewer, second, 3).todo)).toEqual(['soon', 'third', 'second']);
  });

  it('takes the server’s word for it, in the same column or in another', () => {
    const boiler = task('boiler', { status: 'in_progress' });
    const before = board({ in_progress: column([boiler, task('van', { status: 'in_progress' })]) });
    const said: Task = {
      ...boiler,
      dueOn: '2020-02-03',
      due: 'overdue',
      project: { id: 'heating', name: 'Heating', status: 'active' },
      description: 'The one in the cellar.',
      createdBy: 'Astrid Nordvik',
      updatedBy: null,
      createdAt: at,
      updatedAt: at,
      canDelete: true,
    };
    const after = placed(before, itemOf(said));
    expect(shown(after)).toEqual({ todo: [0], in_progress: ['boiler', 'van', 2], done: [0] });
    // Only what a card shows is kept.
    expect(after.in_progress.items[0]).toEqual({
      ...boiler,
      dueOn: '2020-02-03',
      due: 'overdue',
      project: { id: 'heating', name: 'Heating' },
    });
    expect(shown(placed(after, { ...itemOf(said), status: 'todo' }))).toEqual({
      todo: ['boiler', 1],
      in_progress: ['van', 1],
      done: [0],
    });
  });
});

describe('a column with more than one page (§7)', () => {
  const many = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) =>
      task(String(from + i), {
        dueOn: new Date(Date.UTC(2027, 0, 1 + from + i)).toISOString().slice(0, 10),
      }),
    );
  /** What the server answers for a page of this list. */
  const page = (list: TaskListItem[], number: number): TaskPage => ({
    items: list.slice((number - 1) * 50, number * 50),
    total: list.length,
    page: number,
  });

  it('is asked for page by page, and is the whole list at last', () => {
    const list = many(0, 120);
    let now = filled(undefined, [page(list, 1)]);
    expect(now).toMatchObject({ total: 120 });
    expect(ids(now)).toEqual(ids(column(list.slice(0, 50))));
    expect(pagesAfter(now)).toEqual([2]);
    now = filled(now, [page(list, 2)]);
    expect(pagesAfter(now)).toEqual([3]);
    now = filled(now, [page(list, 3)]);
    expect(ids(now)).toEqual(ids(column(list)));
  });

  it('misses nobody after cards have left it, and asks for two pages at most', () => {
    const list = many(0, 120);
    let now = board({ todo: filled(undefined, [page(list, 1)]) });
    // Three of the first fifty are finished, so the server's second page starts three further on.
    for (const gone of list.slice(10, 13)) now = placed(now, movedTo(gone, 'done', at));
    const left = list.filter(({ id }) => !['10', '11', '12'].includes(id));
    const asked = pagesAfter(now.todo);
    expect(asked).toEqual([1, 2]);
    const more = filled(
      now.todo,
      asked.map((number) => page(left, number)),
    );
    expect(ids(more)).toEqual(ids(column(left.slice(0, 100))));
    expect(more.total).toBe(117);
    // As many have come as have gone, and it still misses nobody.
    for (const back of list.slice(10, 13)) now = placed(now, movedTo(back, 'todo', at));
    expect(now.todo.items).toHaveLength(50);
    expect(pagesAfter(now.todo)).toEqual([1, 2]);
  });

  it('has nobody twice, and those that came to it are where the server has them', () => {
    const list = many(0, 80);
    const [last] = many(500, 501);
    if (last === undefined) throw new Error('no last one');
    // Moved here, it’s below the ones shown, and the list’s real end comes after them.
    const now = placed(board({ todo: filled(undefined, [page(list, 1)]) }), last);
    expect(ids(now.todo).at(-1)).toBe('500');
    const whole = filled(now.todo, [page([...list, last], 2)]);
    expect(ids(whole)).toEqual(ids(column([...list, last])));
    expect(whole.total).toBe(81);
  });

  it('takes a card that has come to it from the column it was in', () => {
    const before = board({ todo: column([task('boiler'), task('van')], 60) });
    const finished = task('boiler', { status: 'done', doneAt: at });
    const after = refilled(before, 'done', column([finished]));
    expect(shown(after)).toEqual({ todo: ['van', 59], in_progress: [0], done: ['boiler', 1] });
    expect(after.in_progress).toBe(before.in_progress);
  });
});

describe('the arrow keys (§7)', () => {
  const walk = (from: TaskStatus, key: string, direction: 'ltr' | 'rtl') =>
    columnBeside(from, key, direction);

  it('go to the column on that side, as it’s seen', () => {
    expect(walk('todo', 'ArrowRight', 'ltr')).toBe('in_progress');
    expect(walk('in_progress', 'ArrowRight', 'ltr')).toBe('done');
    expect(walk('in_progress', 'ArrowLeft', 'ltr')).toBe('todo');
  });

  it('are mirrored where the columns are', () => {
    expect(walk('todo', 'ArrowLeft', 'rtl')).toBe('in_progress');
    expect(walk('in_progress', 'ArrowLeft', 'rtl')).toBe('done');
    expect(walk('in_progress', 'ArrowRight', 'rtl')).toBe('todo');
  });

  it('stop at the last column, and up, down and other keys go nowhere', () => {
    expect(walk('done', 'ArrowRight', 'ltr')).toBe('done');
    expect(walk('todo', 'ArrowLeft', 'ltr')).toBe('todo');
    expect(walk('done', 'ArrowLeft', 'rtl')).toBe('done');
    for (const key of ['ArrowUp', 'ArrowDown', 'Enter', 'a']) {
      expect(walk('in_progress', key, 'ltr')).toBe('in_progress');
    }
  });
});
