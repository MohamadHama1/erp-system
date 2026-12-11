// The permission matrix (app.md §5, SPEC-identity §10) as code, shared by the menu and the server so
// both use the same table. The server checks it on every request (ADM-1); hiding a menu item is only
// a convenience. T21 adds the first entry; T23 adds the rest of the matrix.
import type { SessionRole } from './session.ts';

export const permissions = {
  /** Inviting people, changing roles, switching accounts off and on (T21). The admin area. */
  'members:manage': ['owner'],
} as const satisfies Record<`${string}:${string}`, readonly SessionRole[]>;

export type Permission = keyof typeof permissions;

/** Whether `role` holds `permission`. Anything not in the matrix is held by nobody. */
export function can(role: SessionRole, permission: string): boolean {
  if (!Object.hasOwn(permissions, permission)) return false;
  const holders: readonly SessionRole[] = permissions[permission as Permission];
  return holders.includes(role);
}
