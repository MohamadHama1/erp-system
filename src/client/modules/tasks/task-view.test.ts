import { describe, expect, it } from 'vitest';
import { taskListQuery } from '../../../shared/tasks/task.ts';
import {
  askFor,
  isNarrowed,
  myTasks,
  taskQueryOf,
  tasksOf,
  taskViewOf,
  type TaskView,
} from './task-view.ts';

const terrace = '0b1c2d3e-4f50-4617-8293-000000000001';
const layla = '0b1c2d3e-4f50-4617-8293-000000000002';

describe('the task list in the address (§6)', () => {
  it('starts with my open tasks, and writes only what differs', () => {
    expect(taskViewOf('', myTasks)).toEqual({
      assignee: 'me',
      project: 'any',
      status: 'open',
      due: 'any',
      page: 1,
    });
    expect(taskQueryOf(myTasks, myTasks)).toBe('');
    const view: TaskView = { ...myTasks, assignee: layla, project: 'none', due: 'week', page: 2 };
    expect(taskQueryOf(view, myTasks)).toBe(`?assignee=${layla}&project=none&due=week&page=2`);
  });

  it('starts with everyone’s on a project’s page, and never leaves the project', () => {
    const start = tasksOf(terrace);
    expect(taskViewOf('', start)).toEqual({ ...myTasks, assignee: 'anyone', project: terrace });
    const mine = { ...start, assignee: 'me' } as const;
    expect(taskQueryOf(mine, start)).toBe('?assignee=me');
    expect(taskViewOf('?assignee=me&project=none', start)).toEqual(mine);
  });

  it('reads back every view it writes', () => {
    for (const start of [myTasks, tasksOf(terrace)]) {
      for (const assignee of ['me', 'anyone', 'unassigned', layla]) {
        for (const status of ['open', 'todo', 'in_progress', 'done'] as const) {
          for (const due of ['any', 'overdue', 'today', 'week', 'none'] as const) {
            const view = { ...start, assignee, status, due, page: 3 };
            expect(taskViewOf(taskQueryOf(view, start), start)).toEqual(view);
          }
        }
      }
    }
  });

  it('falls back to the plain list for anything it doesn’t know', () => {
    for (const query of [
      '?assignee=Layla',
      '?project=Uteservering',
      '?status=archived',
      '?due=2027-01-08',
      '?page=0',
      '?page=10000',
      '?search=boiler',
    ]) {
      expect([query, taskViewOf(query, myTasks)]).toEqual([query, myTasks]);
    }
  });

  it('asks the server for what it shows, in words the server takes', () => {
    const view: TaskView = { ...tasksOf(terrace), status: 'done', page: 4 };
    const asked = Object.fromEntries(new URLSearchParams(askFor(view)));
    expect(taskListQuery.parse(asked)).toEqual(view);
  });

  it('is narrowed by a filter, and not by a page', () => {
    expect(isNarrowed(myTasks, myTasks)).toBe(false);
    expect(isNarrowed({ ...myTasks, page: 2 }, myTasks)).toBe(false);
    for (const change of [
      { assignee: 'anyone' },
      { project: 'none' },
      { status: 'done' },
      { due: 'today' },
    ] as const) {
      expect(isNarrowed({ ...myTasks, ...change }, myTasks)).toBe(true);
    }
  });
});
