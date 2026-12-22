// Calendar days without a time zone (T35).
import { describe, expect, it } from 'vitest';
import { addDays, addYears, dayIn } from './days.ts';

describe('addDays', () => {
  it.each([
    ['2026-12-31', 1, '2027-01-01'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2026-03-01', -1, '2026-02-28'],
    // The days Sweden and Germany change their clocks are as long as any other.
    ['2026-03-29', 1, '2026-03-30'],
    ['2026-10-25', 1, '2026-10-26'],
    ['2026-06-15', 0, '2026-06-15'],
  ] as const)('%s and %i day(s) is %s', (day, days, expected) => {
    expect(addDays(day, days)).toBe(expected);
  });
});

describe('addYears', () => {
  it.each([
    ['2027-04-01', 2, '2029-04-01'],
    ['2026-01-01', -2, '2024-01-01'],
    ['2028-02-29', 1, '2029-03-01'],
  ] as const)('%s and %i year(s) is %s', (day, years, expected) => {
    expect(addYears(day, years)).toBe(expected);
  });
});

describe('dayIn', () => {
  it('is the day it is there, not the day in UTC', () => {
    // 23:30 UTC is already the next day in Stockholm, an hour ahead in winter and two in summer.
    expect(dayIn('Europe/Stockholm', new Date('2026-12-22T22:59:59Z'))).toBe('2026-12-22');
    expect(dayIn('Europe/Stockholm', new Date('2026-12-22T23:00:00Z'))).toBe('2026-12-23');
    expect(dayIn('Europe/Berlin', new Date('2026-07-01T22:00:00Z'))).toBe('2026-07-02');
  });
});
