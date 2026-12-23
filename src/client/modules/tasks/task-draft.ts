// The task form as typed (SPEC-tasks §4, §13, T39), the body it sends, and what it offers. It's
// checked with the server's own schema, so a field shows what's wrong before anything is sent.
import type { SessionRole } from '../../../shared/identity/session.ts';
import type { AssignablePeople } from '../../../shared/tasks/project.ts';
import {
  emptyTask,
  mustBeOwn,
  taskBody,
  type ProjectChoices,
  type Task,
  type TaskInput,
  type TaskPerson,
  type TaskPriority,
  type TaskStatus,
} from '../../../shared/tasks/task.ts';
import { fieldCodesOf, type FieldCodes } from '../../lib/field-codes.ts';

/** Empty texts are "none": no project, nobody, no date. */
export interface TaskDraft {
  title: string;
  description: string;
  projectId: string;
  assigneeId: string;
  dueOn: string;
  priority: TaskPriority;
  status: TaskStatus;
}

export const emptyTaskDraft: TaskDraft = {
  title: '',
  description: '',
  projectId: '',
  assigneeId: '',
  dueOn: '',
  priority: emptyTask.priority,
  status: emptyTask.status,
};

export function draftOfTask(task: Task): TaskDraft {
  return {
    title: task.title,
    description: task.description ?? '',
    projectId: task.project?.id ?? '',
    assigneeId: task.assignee?.id ?? '',
    dueOn: task.dueOn ?? '',
    priority: task.priority,
    status: task.status,
  };
}

export function sameTask(a: TaskDraft, b: TaskDraft): boolean {
  return (Object.keys(a) as (keyof TaskDraft)[]).every((field) => a[field] === b[field]);
}

const orNull = (value: string) => (value === '' ? null : value);

export function bodyOfTask(draft: TaskDraft): TaskInput {
  return {
    ...draft,
    projectId: orNull(draft.projectId),
    assigneeId: orNull(draft.assigneeId),
    dueOn: orNull(draft.dueOn),
  };
}

/** Checks the form as the server will: the field codes, or none when it's fine. */
export function checkTask(draft: TaskDraft): FieldCodes | undefined {
  const result = taskBody.safeParse(bodyOfTask(draft));
  return result.success ? undefined : fieldCodesOf(result.error);
}

const byName = (language: string) => {
  const { compare } = new Intl.Collator(language);
  return (a: { name: string }, b: { name: string }) => compare(a.name, b.name);
};

/**
 * Whom the form offers, by name: everyone active who can open the task there, and whoever has it
 * already, if they were switched off since. Without an answer (a project that's out of reach by
 * now), only whoever has it.
 */
export function assigneeChoices(
  found: AssignablePeople | undefined,
  current: TaskPerson | null,
  language: string,
): TaskPerson[] {
  const active = (found?.people ?? []).filter((person) => person.active);
  const missing = current !== null && !active.some((person) => person.id === current.id);
  return [...active, ...(missing ? [current] : [])].sort(byName(language));
}

/**
 * Whom the task belongs to once its project has changed: whoever was chosen, if they can open it
 * there, or nobody. An Employee's task without a project is always their own (§5).
 */
export function assigneeIn(
  found: AssignablePeople,
  assigneeId: string,
  role: SessionRole,
  projectId: string | null,
): string {
  if (mustBeOwn(role, projectId)) return found.you;
  const fits = found.people.some((person) => person.id === assigneeId && person.active);
  return fits ? assigneeId : '';
}

/** The projects the form offers, by name: the active ones, and the one the task is on already. */
export function projectChoices(
  { projects }: ProjectChoices,
  current: Task['project'],
  language: string,
): { id: string; name: string }[] {
  const active = projects.filter((project) => project.status === 'active');
  const missing = current !== null && !active.some((project) => project.id === current.id);
  return [...active, ...(missing ? [current] : [])]
    .map(({ id, name }) => ({ id, name }))
    .sort(byName(language));
}
