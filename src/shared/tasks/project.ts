// Projects, shared by the browser and the server so both check the same shapes (SPEC-tasks §3, §11,
// T38). The server has the final say (INP-1).
// - Names and descriptions are plain text the company writes. A description keeps its lines.
// - People are named by their membership's ID, as on the staff pages.
import { z } from 'zod';
import { optionalLines, requiredText } from '../fields.ts';

export const projectStatuses = ['active', 'done', 'archived'] as const;
export type ProjectStatus = (typeof projectStatuses)[number];

export const maxDescriptionLength = 2000;
/** Far more than a small business has, so a list of IDs can't grow without end. */
export const maxProjectMembers = 200;
/** The list's page size. */
export const projectPageSize = 50;
/** Members named in the list; the rest are counted. */
export const listedMembers = 3;

const fields = z
  .object({
    name: requiredText(100),
    description: optionalLines(maxDescriptionLength),
    customerId: z.uuid().nullable(),
    memberIds: z
      .array(z.uuid())
      .max(maxProjectMembers)
      .transform((ids) => [...new Set(ids)]),
  })
  .strict();

/** A new project (`POST …/projects`). It starts active, and who created it is the session's. */
export const projectBody = fields;
export type ProjectInput = z.input<typeof fields>;
export type ProjectDetails = z.output<typeof fields>;

/** A changed project (`PUT …/projects/:id`), with the `updatedAt` the change started from. */
export const projectSaveBody = fields.extend({ updatedAt: z.iso.datetime() }).strict();
export type ProjectSave = z.input<typeof projectSaveBody>;

export const emptyProject: ProjectInput = {
  name: '',
  description: null,
  customerId: null,
  memberIds: [],
};

/**
 * A change of status names the one it started from, so a page that's behind can't restore a project
 * someone else has just archived.
 */
export const projectStatusBody = z
  .object({ from: z.enum(projectStatuses), to: z.enum(projectStatuses) })
  .strict();
export type ProjectStatusChange = z.output<typeof projectStatusBody>;

/** One project, by its ID, in the workspace from the URL. */
export const projectParams = z
  .object({ workspace: z.string().min(3).max(40), id: z.uuid() })
  .strict();

/** A page of the list (`GET …/projects`): codes and numbers only, never a name (LOG-2). */
export const projectListQuery = z
  .object({
    status: z.enum(projectStatuses).default('active'),
    /** The reader's, for the order of names: å, ä and ö come last in Swedish. */
    language: z.enum(['en', 'sv', 'de', 'ar']).default('en'),
    page: z
      .string()
      .regex(/^[1-9]\d{0,3}$/)
      .transform(Number)
      .default(1),
  })
  .strict();
export type ProjectList = z.output<typeof projectListQuery>;

/** Someone on a project: a name, and nothing else about them (§5). */
export interface ProjectPerson {
  /** Their membership's ID. */
  id: string;
  name: string;
  /** False once their account is switched off: they stay, marked, but can't be chosen again. */
  active: boolean;
  /**
   * How many open tasks lose their assignee if this person is taken off (§3, T39): none for an Owner
   * or a Manager, who keep theirs. Only for whoever can take them off.
   */
  openTasks?: number;
}

export interface ProjectCustomer {
  id: string;
  name: string;
  archived: boolean;
}

/** One line of the list. */
export interface ProjectListItem {
  id: string;
  name: string;
  status: ProjectStatus;
  customer: ProjectCustomer | null;
  /** The first `listedMembers`, by name. */
  members: string[];
  memberCount: number;
  openTasks: number;
}

export interface ProjectPage {
  items: ProjectListItem[];
  /** How many projects match, on all pages together: only those within the asker's reach. */
  total: number;
  page: number;
}

/** One project, as its page shows it. */
export interface Project {
  id: string;
  name: string;
  description: string | null;
  customer: ProjectCustomer | null;
  members: ProjectPerson[];
  status: ProjectStatus;
  /** All its tasks, and the ones that aren't done. A project with tasks can't be deleted (§3). */
  tasks: number;
  openTasks: number;
  /**
   * Who created it, null once they've been deleted. Left out for an Employee, who sees the names of
   * the people on their projects only (§5).
   */
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * `GET …/tasks/people`: whom the asker can choose, for a project or a task (§5). Those switched off
 * are marked: they can't be chosen, but they may still have tasks to find and hand on.
 */
export interface AssignablePeople {
  people: { id: string; name: string; active: boolean }[];
  /** The asker's own membership's ID. */
  you: string;
}

/** The refusals' field codes: a customer or a person who can't be chosen, whatever the reason. */
export const cannotBeChosen = 'cannot_be_chosen';
