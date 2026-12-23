import { describe, expect, it } from 'vitest';
import type { AssignablePeople } from '../../../shared/tasks/project.ts';
import type { ProjectChoices, Task } from '../../../shared/tasks/task.ts';
import {
  assigneeChoices,
  assigneeIn,
  bodyOfTask,
  checkTask,
  draftOfTask,
  emptyTaskDraft,
  projectChoices,
  sameTask,
} from './task-draft.ts';

const id = (n: number) => `0b1c2d3e-4f50-4617-8293-${String(n).padStart(12, '0')}`;
const layla = { id: id(1), name: 'Layla Haddad', active: true };
const omar = { id: id(2), name: 'Omar Öst', active: true };
const sven = { id: id(3), name: 'Sven Åberg', active: false };
const terrace = { id: id(4), name: 'Uteservering', status: 'done' as const };
const task: Task = {
  id: id(5),
  title: 'Beställ bord',
  description: 'Sex runda.',
  project: terrace,
  assignee: sven,
  dueOn: '2027-01-08',
  due: null,
  priority: 'high',
  status: 'in_progress',
  doneAt: null,
  createdBy: 'Johan Ek',
  updatedBy: 'Johan Ek',
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
  canDelete: true,
};
const people: AssignablePeople = { people: [omar, layla], you: layla.id };

describe('the task form', () => {
  it('sends back what the task held', () => {
    expect(bodyOfTask(draftOfTask(task))).toEqual({
      title: 'Beställ bord',
      description: 'Sex runda.',
      projectId: terrace.id,
      assigneeId: sven.id,
      dueOn: '2027-01-08',
      priority: 'high',
      status: 'in_progress',
    });
    expect(checkTask(draftOfTask(task))).toBeUndefined();
  });

  it('needs a title, and sends nothing for what’s left empty', () => {
    expect(checkTask(emptyTaskDraft)).toEqual({ title: 'too_small' });
    expect(bodyOfTask({ ...emptyTaskDraft, title: 'Ring' })).toEqual({
      title: 'Ring',
      description: '',
      projectId: null,
      assigneeId: null,
      dueOn: null,
      priority: 'normal',
      status: 'todo',
    });
  });

  it('says when a description is too long or a date can’t be right', () => {
    const draft = { ...emptyTaskDraft, title: 'Ring' };
    expect(checkTask({ ...draft, description: 'x'.repeat(5001), dueOn: '0207-01-08' })).toEqual({
      description: 'too_big',
      dueOn: 'range',
    });
  });

  it('knows whether anything changed', () => {
    const draft = draftOfTask(task);
    expect(sameTask(draft, draftOfTask(task))).toBe(true);
    for (const change of [{ title: 'Bord' }, { assigneeId: '' }, { dueOn: '' }]) {
      expect(sameTask(draft, { ...draft, ...change })).toBe(false);
    }
  });
});

describe('whom the form offers', () => {
  it('is everyone active by name, and the one who has it if they were switched off', () => {
    const everyone = { ...people, people: [...people.people, sven] };
    expect(assigneeChoices(everyone, null, 'sv')).toEqual([layla, omar]);
    expect(assigneeChoices(everyone, sven, 'sv')).toEqual([layla, omar, sven]);
    // They have it still, but the project isn't one the reader sees any more.
    expect(assigneeChoices(undefined, layla, 'sv')).toEqual([layla]);
  });

  it('keeps whom was chosen when the project changes, if they can open it there', () => {
    expect(assigneeIn(people, omar.id, 'manager', terrace.id)).toBe(omar.id);
    expect(assigneeIn(people, sven.id, 'manager', terrace.id)).toBe('');
    expect(assigneeIn(people, '', 'manager', null)).toBe('');
  });

  it('is only themselves for an Employee without a project', () => {
    const only: AssignablePeople = { people: [layla], you: layla.id };
    expect(assigneeIn(only, '', 'employee', null)).toBe(layla.id);
    expect(assigneeIn(only, omar.id, 'employee', null)).toBe(layla.id);
    expect(assigneeIn(people, '', 'employee', terrace.id)).toBe('');
  });
});

describe('the projects the form offers', () => {
  const choices: ProjectChoices = {
    projects: [
      { id: id(6), name: 'Ärla', status: 'active' },
      { id: id(7), name: 'Hemsida', status: 'active' },
      { id: id(8), name: 'Inventering', status: 'done' },
    ],
  };

  it('are the active ones by name, and the one the task is on', () => {
    const names = (current: Task['project']) =>
      projectChoices(choices, current, 'sv').map((project) => project.name);
    expect(names(null)).toEqual(['Hemsida', 'Ärla']);
    expect(names(terrace)).toEqual(['Hemsida', 'Uteservering', 'Ärla']);
    expect(names({ id: id(7), name: 'Hemsida', status: 'active' })).toEqual(['Hemsida', 'Ärla']);
  });
});
