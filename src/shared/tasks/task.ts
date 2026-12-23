// Tasks, shared by the browser and the server so both check the same shapes (SPEC-tasks §4 to §6,
// §11, T39). The server has the final say (INP-1).
// - Titles and descriptions are plain text the company writes. A description keeps its lines.
// - People are named by their membership's ID, as on the staff pages.
import { z } from 'zod';
import { optionalLines, requiredText } from '../fields.ts';
import { reachOf } from '../identity/permissions.ts';
import type { SessionRole } from '../identity/session.ts';
import type { IsoDate } from '../jurisdiction/types.ts';
import type { ProjectStatus } from './project.ts';

/** From the least to the most pressing: the list sorts by this order. */
export const taskPriorities = ['low', 'normal', 'high', 'urgent'] as const;
export type TaskPriority = (typeof taskPriorities)[number];

export const taskStatuses = ['todo', 'in_progress', 'done'] as const;
export type TaskStatus = (typeof taskStatuses)[number];

export const maxTitleLength = 200;
export const maxTaskDescriptionLength = 5000;
/** The list's page size. */
export const taskPageSize = 50;
/** The project choices' cap: the active ones first, then those finished most recently. */
export const maxProjectChoices = 500;

/** Years a task can be due in. A slip such as 0207 for 2027 is caught here. */
export const firstDue = '2000-01-01';
export const lastDue = '2099-12-31';

const fields = z
  .object({
    title: requiredText(maxTitleLength),
    description: optionalLines(maxTaskDescriptionLength),
    projectId: z.uuid().nullable(),
    assigneeId: z.uuid().nullable(),
    dueOn: z.iso
      .date()
      .refine((day) => day >= firstDue && day <= lastDue, 'range')
      .nullable(),
    priority: z.enum(taskPriorities),
    status: z.enum(taskStatuses),
  })
  .strict();

/** A new task (`POST …/tasks`). Who created it is the session's. */
export const taskBody = fields;
export type TaskInput = z.input<typeof fields>;
export type TaskDetails = z.output<typeof fields>;

/** A changed task (`PUT …/tasks/:id`), with the `updatedAt` the change started from. */
export const taskSaveBody = fields.extend({ updatedAt: z.iso.datetime() }).strict();
export type TaskSave = z.input<typeof taskSaveBody>;

export const emptyTask: TaskInput = {
  title: '',
  description: null,
  projectId: null,
  assigneeId: null,
  dueOn: null,
  priority: 'normal',
  status: 'todo',
};

/** Names the status it started from, so nobody finishes a task that was just reopened (§4). */
export const taskStatusBody = z
  .object({ from: z.enum(taskStatuses), to: z.enum(taskStatuses) })
  .strict();
export type TaskStatusChange = z.output<typeof taskStatusBody>;

/** One task, by its ID, in the workspace from the URL. */
export const taskParams = z.object({ workspace: z.string().min(3).max(40), id: z.uuid() }).strict();

export const assigneeFilters = ['me', 'unassigned', 'anyone'] as const;
export const projectFilters = ['any', 'none'] as const;
export const statusFilters = ['open', ...taskStatuses] as const;
/** `week` is today and the six days after it. */
export const dueFilters = ['any', 'overdue', 'today', 'week', 'none'] as const;

/** A page of the list (`GET …/tasks`, §6): IDs, codes and numbers only, never a title (LOG-2). */
export const taskListQuery = z
  .object({
    assignee: z.union([z.enum(assigneeFilters), z.uuid()]).default('me'),
    project: z.union([z.enum(projectFilters), z.uuid()]).default('any'),
    status: z.enum(statusFilters).default('open'),
    due: z.enum(dueFilters).default('any'),
    page: z
      .string()
      .regex(/^[1-9]\d{0,3}$/)
      .transform(Number)
      .default(1),
  })
  .strict();
export type TaskList = z.output<typeof taskListQuery>;

/** Whom a task can be given to (`GET …/tasks/people`): in this project, or without one. */
export const assignableQuery = z.object({ project: z.uuid().optional() }).strict();

/** `GET …/tasks/projects`: the projects within the asker's reach that aren't archived. */
export interface ProjectChoices {
  projects: { id: string; name: string; status: Exclude<ProjectStatus, 'archived'> }[];
}

/** Whether a task is late or due today (§4). Nothing is, once it's done. */
export type Due = 'overdue' | 'today' | null;

/** Worked out each time it's shown, from the day it is at the company. */
export function dueOf(
  { dueOn, status }: { dueOn: string | null; status: TaskStatus },
  today: IsoDate,
): Due {
  if (dueOn === null || status === 'done') return null;
  if (dueOn < today) return 'overdue';
  return dueOn === today ? 'today' : null;
}

/**
 * Whether a task has to be the asker's own (§5): an Employee's is, without a project, as nobody else
 * would see it but the Owners and Managers.
 */
export function mustBeOwn(role: SessionRole, projectId: string | null): boolean {
  return projectId === null && reachOf(role, 'tasks:write') !== 'all';
}

export interface TaskPerson {
  /** Their membership's ID. */
  id: string;
  name: string;
  /** False once their account is switched off: they keep the task, marked. */
  active: boolean;
}

/** One line of the list. */
export interface TaskListItem {
  id: string;
  title: string;
  project: { id: string; name: string } | null;
  assignee: TaskPerson | null;
  dueOn: string | null;
  due: Due;
  priority: TaskPriority;
  status: TaskStatus;
  /** When it was last finished; null while it's open. */
  doneAt: string | null;
}

export interface TaskPage {
  items: TaskListItem[];
  /** How many tasks match, on all pages together: only those within the asker's reach. */
  total: number;
  page: number;
}

/** One task, as its page shows it. */
export interface Task extends Omit<TaskListItem, 'project'> {
  description: string | null;
  /** In an archived one, the task can only be read. */
  project: { id: string; name: string; status: ProjectStatus } | null;
  /** Names, or null once that person has been deleted. */
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  /** Whether the asker may delete it: whoever created it, and any Owner or Manager (§5). */
  canDelete: boolean;
}
