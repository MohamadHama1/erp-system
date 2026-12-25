import { describe, expect, it } from 'vitest';
import { daysFrom, mondayOf, weekNumber } from './week.ts';

describe('a week, from Monday (SPEC-calendar §7)', () => {
  it.each([
    ['2027-01-11', '2027-01-11'],
    ['2027-01-12', '2027-01-11'],
    ['2027-01-17', '2027-01-11'],
    ['2027-01-01', '2026-12-28'],
    ['2028-03-01', '2028-02-28'],
  ] as const)('%s is in the week of %s', (day, monday) => {
    expect(mondayOf(day)).toBe(monday);
  });

  it.each([
    ['2027-01-04', 1],
    ['2027-01-12', 2],
    // The first days of a year can belong to the last week of the one before (ISO 8601).
    ['2027-01-03', 53],
    ['2026-12-28', 53],
    ['2024-12-30', 1],
    ['2028-01-02', 52],
  ] as const)('%s is in week %i', (day, week) => {
    expect(weekNumber(day)).toBe(week);
  });

  it('lists its days in order', () => {
    expect(daysFrom('2027-02-26', '2027-03-01')).toEqual([
      '2027-02-26',
      '2027-02-27',
      '2027-02-28',
      '2027-03-01',
    ]);
  });
});
