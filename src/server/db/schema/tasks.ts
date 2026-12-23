// Projects, who is on them (SPEC-tasks §3, §10, T38), and their tasks (§4, T39).
// - Not encrypted: names, titles and descriptions are internal text, like the notes on customers. The
//   forms ask people to leave health and other private details out (§10).
// - Kept until someone deletes the project or the task, or the company is deleted. They outlive the
//   people named in them and the customer a project was for: deleting any of those empties the link
//   (§9).
import {
  date,
  datetime,
  index,
  mysqlEnum,
  mysqlTable,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { maxDescriptionLength, projectStatuses } from '../../../shared/tasks/project.ts';
import {
  maxTaskDescriptionLength,
  maxTitleLength,
  taskPriorities,
  taskStatuses,
} from '../../../shared/tasks/task.ts';
import { customers } from './customers.ts';
import { companies, users } from './identity.ts';

const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 });

export const projects = mysqlTable(
  'projects',
  {
    /** A random UUID (TEN-1). */
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    name: varchar('name', { length: 100 }).notNull(),
    /** Plain text, with `\n` between lines. */
    description: varchar('description', { length: maxDescriptionLength }),
    /** Whom it's for. It stays when they're archived, and is emptied when they're deleted. */
    customerId: varchar('customer_id', { length: 36 }).references(() => customers.id, {
      onDelete: 'set null',
    }),
    status: mysqlEnum('status', projectStatuses).notNull(),
    /** Who created it, from their session. Emptied when they're deleted. */
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').notNull(),
    /** Every save moves it, so a save that started from an older version is noticed. */
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [index('projects_company_idx').on(table.companyId, table.status)],
);

/** Who is on a project. For an Employee, it's what lets them see it (§5). */
export const projectMembers = mysqlTable(
  'project_members',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    projectId: varchar('project_id', { length: 36 })
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('project_members_person_unique').on(table.projectId, table.userId),
    // A person's projects: what an Employee sees, and their export and deletion.
    index('project_members_company_idx').on(table.companyId, table.userId),
  ],
);

export const tasks = mysqlTable(
  'tasks',
  {
    /** A random UUID (TEN-1). */
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    /** Empty without a project. A project can't be deleted while it has tasks (§3). */
    projectId: varchar('project_id', { length: 36 }).references(() => projects.id),
    title: varchar('title', { length: maxTitleLength }).notNull(),
    /** Plain text, with `\n` between lines. */
    description: varchar('description', { length: maxTaskDescriptionLength }),
    /** Whose it is, or empty. Emptied when they're deleted. */
    assigneeUserId: varchar('assignee_user_id', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    /** A day, not a moment: whether it has passed goes by the company's own clock. */
    dueOn: date('due_on', { mode: 'string' }),
    /** Sorts in this order, `low` first. */
    priority: mysqlEnum('priority', taskPriorities).notNull(),
    status: mysqlEnum('status', taskStatuses).notNull(),
    /** When it was last set to done. Emptied when it's reopened. */
    doneAt: timestamp('done_at'),
    /** Who created and last changed it, from their sessions. Emptied when they're deleted. */
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    updatedBy: varchar('updated_by', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').notNull(),
    /** Every save moves it, so a save that started from an older version is noticed. */
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [
    // The list's three ways in: a whole company, one person, one project.
    index('tasks_company_idx').on(table.companyId, table.status, table.dueOn),
    index('tasks_assignee_idx').on(table.companyId, table.assigneeUserId, table.status),
    index('tasks_project_idx').on(table.companyId, table.projectId, table.status),
  ],
);
