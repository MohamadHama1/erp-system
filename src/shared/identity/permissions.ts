// The permission matrix (app.md §5, SPEC-identity §10 and "T23: design") as code, shared by the menu
// and the server so both use the same table. The server checks it on every request (ADM-1); hiding
// a menu item is only a convenience.
//
// Each permission says, for each role that holds it, how far it reaches: `all` records, a Manager's
// `team`, or the person's `own`. The access guard only asks whether the role holds it (`can`). Each
// module's service asks how far (`reachOf`) and filters its records, which is the record-level half
// of ADM-1. A role that isn't listed doesn't hold the permission.
import type { SessionRole } from './session.ts';

export type Reach = 'all' | 'team' | 'own';

type Holders = Readonly<Partial<Record<SessionRole, Reach>>>;

function frozen<T extends Record<`${string}:${string}`, Holders>>(table: T): Readonly<T> {
  for (const holders of Object.values(table)) Object.freeze(holders);
  return Object.freeze(table);
}

export const permissions = frozen({
  // Company settings, users and roles: the admin area (ADM-2).
  /** The company's profile and settings (the `company` module). */
  'company:manage': { owner: 'all' },
  /** Inviting people, changing roles, switching accounts off and on, resetting 2FA (T21, T23). */
  'members:manage': { owner: 'all' },

  // Customers
  'customers:read': { owner: 'all', manager: 'all', employee: 'all' },
  'customers:note': { owner: 'all', manager: 'all', employee: 'all' },
  /** Adding, editing and archiving customers. */
  'customers:manage': { owner: 'all', manager: 'all' },

  // Projects and tasks: an Employee's own tasks and the projects they belong to.
  'tasks:read': { owner: 'all', manager: 'all', employee: 'own' },
  'tasks:write': { owner: 'all', manager: 'all', employee: 'own' },
  /** Creating, changing and archiving projects, and choosing who is on them (SPEC-tasks §3, T38). */
  'projects:manage': { owner: 'all', manager: 'all' },

  // Quotes and invoices
  'sales:read': { owner: 'all', manager: 'all' },
  /** Creating and sending quotes and invoices, and marking invoices paid. */
  'sales:write': { owner: 'all', manager: 'all' },
  /** Cancelling an issued invoice, with a cancellation invoice. */
  'invoices:cancel': { owner: 'all' },

  // Expenses: an Employee submits and sees their own.
  'expenses:read': { owner: 'all', manager: 'all', employee: 'own' },
  'expenses:write': { owner: 'all', manager: 'all', employee: 'own' },
  /** Approving, rejecting, cancelling and paying back (SPEC-finance §4, T50). Never a Manager's own. */
  'expenses:approve': { owner: 'all', manager: 'all' },

  // Finance overview and reports
  'finance:read': { owner: 'all', manager: 'all' },

  // Calendar: everyone sees it all; an Employee edits their own appointments.
  'calendar:read': { owner: 'all', manager: 'all', employee: 'all' },
  'calendar:write': { owner: 'all', manager: 'all', employee: 'own' },

  // Employee profiles: a Manager sees their team, an Employee their own.
  'staff:read': { owner: 'all', manager: 'team', employee: 'own' },
  /** Changing profiles: position, start date, leave days and manager (SPEC-staff §3, T34). */
  'staff:manage': { owner: 'all' },

  // Leave: everyone asks for their own; the Owner approves anyone's, a Manager their team's.
  'leave:request': { owner: 'own', manager: 'own', employee: 'own' },
  'leave:approve': { owner: 'all', manager: 'team' },

  // Security log, data export and deletion: the Owner only.
  'security-log:read': { owner: 'all' },
  'privacy:export': { owner: 'all' },
  'privacy:delete': { owner: 'all' },
});

export type Permission = keyof typeof permissions;

/** How far `role` reaches with `permission`, or undefined when it doesn't hold it. */
export function reachOf(role: SessionRole, permission: string): Reach | undefined {
  if (!Object.hasOwn(permissions, permission)) return undefined;
  const holders: Holders = permissions[permission as Permission];
  return Object.hasOwn(holders, role) ? holders[role] : undefined;
}

/** Whether `role` holds `permission`. Anything not in the matrix is held by nobody. */
export function can(role: SessionRole, permission: string): boolean {
  return reachOf(role, permission) !== undefined;
}
