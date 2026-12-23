// Projects and who is on them (SPEC-tasks §3, §10, T38). The tasks themselves come with T39.
// - Not encrypted: names and descriptions are internal text, like the notes on customers. The form
//   asks people to leave health and other private details out (§10).
// - Kept until someone deletes the project, or the company is deleted. A project outlives the person
//   who created it and the customer it was for: deleting either empties the link (§9).
import {
  datetime,
  index,
  mysqlEnum,
  mysqlTable,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { maxDescriptionLength, projectStatuses } from '../../../shared/tasks/project.ts';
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
