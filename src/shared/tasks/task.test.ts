// What a task may hold, what its addresses may say, and when it's late (SPEC-tasks §4, §6, §11, T39).
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../jurisdiction/types.ts';
import {
  assignableQuery,
  dueOf,
  emptyTask,
  maxTaskDescriptionLength,
  mustBeOwn,
  taskBody,
  taskListQuery,
  taskSaveBody,
  taskStatusBody,
  type TaskInput,
} from './task.ts';

const id = (n: number) => `0b1c2d3e-4f50-4617-8293-${String(n).padStart(12, '0')}`;
const boiler: TaskInput = {
  title: 'Fix the boiler',
  description: 'In the basement.\nThe key is at the desk.',
  projectId: id(1),
  assigneeId: id(2),
  dueOn: '2027-01-08',
  priority: 'high',
  status: 'in_progress',
};
const parsed = (change: Record<string, unknown>) => taskBody.safeParse({ ...boiler, ...change });
const problem = (change: Record<string, unknown>) => parsed(change).error?.issues[0]?.code;

describe('a task', () => {
  it('keeps every field, and needs only a title', () => {
    expect(taskBody.parse(boiler)).toEqual(boiler);
    expect(taskBody.parse({ ...emptyTask, title: 'Call Åsa' })).toEqual({
      title: 'Call Åsa',
      description: null,
      projectId: null,
      assigneeId: null,
      dueOn: null,
      priority: 'normal',
      status: 'todo',
    });
  });

  it('has a title of 1 to 200 characters on one line', () => {
    expect(taskBody.parse({ ...boiler, title: '  Mo\u0308bler ' }).title).toBe('Möbler');
    expect(parsed({ title: 'å'.repeat(200) }).success).toBe(true);
    expect(problem({ title: 'å'.repeat(201) })).toBe('too_big');
    for (const empty of ['', '   ']) expect(problem({ title: empty })).toBe('too_small');
    expect(parsed({ title: 'Two\nlines' }).success).toBe(false);
  });

  it('has a description of up to 5,000 characters that keeps its lines', () => {
    expect(taskBody.parse({ ...boiler, description: ' one\r\ntwo ' }).description).toBe('one\ntwo');
    expect(taskBody.parse({ ...boiler, description: ' \n ' }).description).toBeNull();
    expect(parsed({ description: 'ö'.repeat(maxTaskDescriptionLength) }).success).toBe(true);
    expect(problem({ description: 'ö'.repeat(maxTaskDescriptionLength + 1) })).toBe('too_big');
    expect(parsed({ description: 'Paid\u0000 in full' }).success).toBe(false);
  });

  it('is due on a real day, or on none', () => {
    expect(parsed({ dueOn: null }).success).toBe(true);
    expect(parsed({ dueOn: '2028-02-29' }).success).toBe(true);
    for (const wrong of ['2027-02-29', '2027-1-8', '08/01/2027', '2027-01-08T10:00:00Z', '']) {
      expect([wrong, parsed({ dueOn: wrong }).success]).toEqual([wrong, false]);
    }
    // A year typed wrong, such as 0207 for 2027.
    for (const wrong of ['0207-01-08', '1999-12-31', '2100-01-01']) {
      expect([wrong, parsed({ dueOn: wrong }).success]).toEqual([wrong, false]);
    }
  });

  it('has a priority and a status from the lists', () => {
    expect(parsed({ priority: 'asap' }).success).toBe(false);
    expect(parsed({ status: 'open' }).success).toBe(false);
    expect(parsed({ status: undefined }).success).toBe(false);
  });

  it('names no creator, time or company', () => {
    for (const extra of ['createdBy', 'updatedBy', 'createdAt', 'doneAt', 'companyId', 'id']) {
      expect(problem({ [extra]: id(9) })).toBe('unrecognized_keys');
    }
  });

  it('is saved with the version the change started from', () => {
    const updatedAt = '2026-12-23T09:00:00.000Z';
    expect(taskSaveBody.parse({ ...boiler, updatedAt })).toEqual({ ...boiler, updatedAt });
    expect(taskSaveBody.safeParse(boiler).success).toBe(false);
  });

  it('changes status by naming the one it had', () => {
    expect(taskStatusBody.safeParse({ from: 'todo', to: 'done' }).success).toBe(true);
    expect(taskStatusBody.safeParse({ to: 'done' }).success).toBe(false);
    expect(taskStatusBody.safeParse({ from: 'todo', to: 'archived' }).success).toBe(false);
  });
});

describe('the list’s address (§6)', () => {
  it('opens on the reader’s own open tasks', () => {
    expect(taskListQuery.parse({})).toEqual({
      assignee: 'me',
      project: 'any',
      status: 'open',
      due: 'any',
      page: 1,
    });
  });

  it('takes every filter, together', () => {
    const all = { assignee: id(2), project: id(1), status: 'done', due: 'week' } as const;
    expect(taskListQuery.parse({ ...all, page: '3' })).toEqual({ ...all, page: 3 });
    for (const [field, values] of [
      ['assignee', ['me', 'unassigned', 'anyone']],
      ['project', ['any', 'none']],
      ['status', ['open', 'todo', 'in_progress', 'done']],
      ['due', ['any', 'overdue', 'today', 'week', 'none']],
    ] as const) {
      for (const value of values) {
        expect(taskListQuery.parse({ [field]: value })).toMatchObject({ [field]: value });
      }
    }
  });

  it('holds IDs and codes only, never a name (LOG-2)', () => {
    for (const wrong of [
      { assignee: 'Layla' },
      { project: 'Uteservering' },
      { status: 'archived' },
      { due: '2027-01-08' },
      { page: '0' },
      { page: '99999' },
      { search: 'boiler' },
    ]) {
      expect([wrong, taskListQuery.safeParse(wrong).success]).toEqual([wrong, false]);
    }
    expect(assignableQuery.parse({})).toEqual({});
    expect(assignableQuery.safeParse({ project: id(1) }).success).toBe(true);
    expect(assignableQuery.safeParse({ project: 'none' }).success).toBe(false);
  });
});

describe('when a task is due (§4)', () => {
  const today = '2026-12-23' as IsoDate;

  it('is overdue from the day after, and not on the day itself', () => {
    expect(dueOf({ dueOn: '2026-12-22', status: 'todo' }, today)).toBe('overdue');
    expect(dueOf({ dueOn: '2026-12-23', status: 'in_progress' }, today)).toBe('today');
    expect(dueOf({ dueOn: '2026-12-24', status: 'todo' }, today)).toBeNull();
    expect(dueOf({ dueOn: null, status: 'todo' }, today)).toBeNull();
  });

  it('is never overdue once it’s done', () => {
    expect(dueOf({ dueOn: '2020-01-01', status: 'done' }, today)).toBeNull();
    expect(dueOf({ dueOn: today, status: 'done' }, today)).toBeNull();
  });
});

describe('a task without a project (§5)', () => {
  it('is an Employee’s own, and anyone’s or nobody’s for the others', () => {
    expect(mustBeOwn('employee', null)).toBe(true);
    expect(mustBeOwn('employee', id(1))).toBe(false);
    for (const role of ['owner', 'manager'] as const) {
      expect(mustBeOwn(role, null)).toBe(false);
    }
  });
});
