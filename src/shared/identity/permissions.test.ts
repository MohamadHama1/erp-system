// The permission matrix as code (app.md §5, SPEC-identity §10). T21 adds its first entry.
import { describe, expect, it } from 'vitest';
import { can } from './permissions.ts';

describe('can', () => {
  it('lets only the Owner manage members (T21)', () => {
    expect(can('owner', 'members:manage')).toBe(true);
    expect(can('manager', 'members:manage')).toBe(false);
    expect(can('employee', 'members:manage')).toBe(false);
  });

  it.each(['customers:read', 'members:delete', 'constructor:prototype', 'toString:x', ''])(
    'grants nobody a permission that isn’t in the matrix: %j',
    (permission) => {
      for (const role of ['owner', 'manager', 'employee'] as const) {
        expect(can(role, permission)).toBe(false);
      }
    },
  );
});
