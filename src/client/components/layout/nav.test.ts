import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import { navItemFor, navItems } from './nav.ts';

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
});
