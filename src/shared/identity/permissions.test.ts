// The permission matrix as code (app.md §5, SPEC-identity §10 and "T23: design"). The expected table
// is written out from app.md, row by row, so a change to the code that the matrix doesn't allow
// fails here.
import { describe, expect, it } from 'vitest';
import { can, permissions, reachOf, type Reach } from './permissions.ts';

const roles = ['owner', 'manager', 'employee'] as const;
type Row = readonly [owner: Reach | null, manager: Reach | null, employee: Reach | null];

/** app.md §5's matrix: each row's permissions and how far each role reaches with them. */
const matrix: Record<string, Row> = {
  // Company settings, users and roles: Owner full, nobody else.
  'company:manage': ['all', null, null],
  'members:manage': ['all', null, null],
  // Customers: Owner and Manager full; Employee view and add notes.
  'customers:read': ['all', 'all', 'all'],
  'customers:note': ['all', 'all', 'all'],
  'customers:manage': ['all', 'all', null],
  // Projects and tasks: Owner and Manager all, and they create projects; Employee own tasks and
  // their projects.
  'tasks:read': ['all', 'all', 'own'],
  'tasks:write': ['all', 'all', 'own'],
  'projects:manage': ['all', 'all', null],
  // Quotes and invoices: Owner full; Manager create, send and mark paid; Employee none.
  'sales:read': ['all', 'all', null],
  'sales:write': ['all', 'all', null],
  // Cancel an issued invoice: the Owner only.
  'invoices:cancel': ['all', null, null],
  // Expenses: Owner and Manager all; Employee submit and view own.
  'expenses:read': ['all', 'all', 'own'],
  'expenses:write': ['all', 'all', 'own'],
  // Approving them and paying people back: Owner and Manager (T50).
  'expenses:approve': ['all', 'all', null],
  // Finance overview and reports: Owner and Manager.
  'finance:read': ['all', 'all', null],
  // Calendar: Owner and Manager full; Employee view all, edit own appointments.
  'calendar:read': ['all', 'all', 'all'],
  'calendar:write': ['all', 'all', 'own'],
  // Employee profiles: Owner all, Manager their team, Employee own.
  'staff:read': ['all', 'team', 'own'],
  // Changing them: the Owner only (SPEC-staff §3).
  'staff:manage': ['all', null, null],
  // Leave: Owner approves anyone, Manager their team; everyone requests their own.
  'leave:request': ['own', 'own', 'own'],
  'leave:approve': ['all', 'team', null],
  // Security log, data export, deletion: the Owner only.
  'security-log:read': ['all', null, null],
  'privacy:export': ['all', null, null],
  'privacy:delete': ['all', null, null],
};

describe('the permission matrix', () => {
  it('has exactly the permissions of app.md §5', () => {
    expect(Object.keys(permissions).sort()).toEqual(Object.keys(matrix).sort());
  });

  it.each(Object.entries(matrix))('%s reaches as app.md §5 says', (permission, row) => {
    roles.forEach((role, index) => {
      expect([role, reachOf(role, permission)]).toEqual([role, row[index] ?? undefined]);
      expect([role, can(role, permission)]).toEqual([role, row[index] !== null]);
    });
  });

  it('names every permission area:action', () => {
    for (const permission of Object.keys(permissions)) {
      expect(permission).toMatch(/^[a-z][a-z-]*:[a-z][a-z-]*$/);
    }
  });

  it('gives Managers and Employees nothing of the admin area (ADM-2)', () => {
    for (const permission of ['company:manage', 'members:manage', 'security-log:read']) {
      expect(can('manager', permission)).toBe(false);
      expect(can('employee', permission)).toBe(false);
    }
  });

  it('can’t be changed while the app runs', () => {
    expect(Object.isFrozen(permissions)).toBe(true);
    expect(Object.isFrozen(permissions['members:manage'])).toBe(true);
  });

  it.each(['customers:delete', 'members:delete', 'constructor:prototype', 'toString:x', ''])(
    'grants nobody a permission that isn’t in the matrix: %j',
    (permission) => {
      for (const role of roles) {
        expect(can(role, permission)).toBe(false);
        expect(reachOf(role, permission)).toBeUndefined();
      }
    },
  );

  it.each(['admin', 'constructor', '__proto__', 'toString', ''])(
    'grants nothing to a role that isn’t one: %j',
    (role) => {
      expect(can(role as 'owner', 'customers:read')).toBe(false);
      expect(reachOf(role as 'owner', 'customers:read')).toBeUndefined();
    },
  );
});
