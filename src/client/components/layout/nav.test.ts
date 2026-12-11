import { describe, expect, it } from 'vitest';
import { permissions } from '../../../shared/identity/permissions.ts';
import en from '../../i18n/en.json';
import { canOpen, navItemFor, navItems } from './nav.ts';

describe('navigation map', () => {
  it('finds the page for a path, including deeper paths', () => {
    expect(navItemFor('/')?.key).toBe('dashboard');
    expect(navItemFor('/customers')?.key).toBe('customers');
    expect(navItemFor('/customers/42')?.key).toBe('customers');
    expect(navItemFor('/invoices/F-2026-0047/edit')?.key).toBe('invoices');
  });

  it('finds nothing for an unknown path', () => {
    expect(navItemFor('/nope')).toBeUndefined();
    expect(navItemFor('/customersx')).toBeUndefined();
  });

  it('has a unique path and a title and description in every page', () => {
    expect(new Set(navItems.map((item) => item.path)).size).toBe(navItems.length);
    for (const item of navItems) {
      expect(en.platform.modules[item.key].title).toBeTruthy();
      expect(en.platform.modules[item.key].description).toBeTruthy();
    }
  });

  it('names only permissions that are in the matrix', () => {
    for (const item of navItems) {
      if (item.permission !== undefined)
        expect(Object.keys(permissions)).toContain(item.permission);
    }
  });

  it.each([
    ['owner', navItems.map((item) => item.key)],
    [
      'manager',
      [
        'dashboard',
        'tasks',
        'projects',
        'customers',
        'quotes',
        'invoices',
        'expenses',
        'calendar',
        'staff',
        'reports',
      ],
    ],
    ['employee', ['dashboard', 'tasks', 'projects', 'customers', 'expenses', 'calendar', 'staff']],
  ] as const)('shows the %s only the pages the matrix lets them open', (role, keys) => {
    expect(navItems.filter((item) => canOpen(role, item)).map((item) => item.key)).toEqual(keys);
  });
});
