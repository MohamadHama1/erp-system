import { describe, expect, it } from 'vitest';
import {
  everything,
  expenseQueryOf,
  expenseViewOf,
  isNarrowed,
  monthsToChoose,
  startOf,
  type ExpenseView,
} from './expense-view.ts';

const person = '0b1c2d3e-4f50-4617-8293-000000000001';

describe('the list of expenses in the address (§9)', () => {
  it('opens on what waits for whoever approves, and on everything for an Employee', () => {
    expect(expenseViewOf('', true)).toEqual({ ...everything, status: 'waiting' });
    expect(expenseViewOf('', false)).toEqual(everything);
    expect(startOf(true).status).toBe('waiting');
  });

  it('writes only what differs from where it opens', () => {
    expect(expenseQueryOf(startOf(true), true)).toBe('');
    expect(expenseQueryOf(startOf(false), false)).toBe('');
    expect(expenseQueryOf(everything, true)).toBe('?status=all');
    expect(expenseQueryOf({ ...everything, status: 'waiting' }, false)).toBe('?status=waiting');
    expect(expenseQueryOf({ ...everything, page: 3 }, false)).toBe('?page=3');
  });

  it.each([true, false])('reads back every view it writes (approves: %s)', (approves) => {
    const views: ExpenseView[] = [
      everything,
      { status: 'to-pay-back', month: '2026-12', person, page: 2 },
      { status: 'waiting', month: null, person, page: 1 },
    ];
    for (const view of views) {
      expect(expenseViewOf(expenseQueryOf(view, approves), approves)).toEqual(view);
    }
  });

  it('falls back to where it opens for anything it doesn’t know', () => {
    for (const query of [
      '?status=paid&month=12&person=42&page=0',
      '?status=&month=&person=&page=',
      '?month=2026-13&page=10001',
      '?month=1999-12&page=1.5',
      `?person=${person}'%20OR%201=1`,
    ]) {
      expect(expenseViewOf(query, true)).toEqual(startOf(true));
      expect(expenseViewOf(query, false)).toEqual(startOf(false));
    }
  });

  it('knows an empty list from one where nothing matches', () => {
    expect(isNarrowed({ ...everything, page: 2 }, '')).toBe(false);
    expect(isNarrowed(everything, 'Bygghuset')).toBe(true);
    for (const part of [{ status: 'waiting' }, { month: '2026-12' }, { person }] as const) {
      expect(isNarrowed({ ...everything, ...part }, '')).toBe(true);
    }
  });
});

describe('the months to choose from', () => {
  it('goes back from this month to the first one there can be an expense in', () => {
    expect(monthsToChoose('2026-02-28', '2025-11-01', null)).toEqual([
      '2026-02',
      '2026-01',
      '2025-12',
      '2025-11',
    ]);
  });

  it('keeps the one the address names, even when it’s none of them', () => {
    expect(monthsToChoose('2026-01-15', '2026-01-01', '2024-06')).toEqual(['2026-01', '2024-06']);
    expect(monthsToChoose('2026-02-15', '2026-01-01', '2026-01')).toEqual(['2026-02', '2026-01']);
  });
});
