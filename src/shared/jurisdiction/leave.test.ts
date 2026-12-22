// Annual leave (SPEC-jurisdiction §8): the least a law gives, in Semesterlag (1977:480) 4 § and
// § 3 BUrlG, and the leave year, illness during leave and half days (SPEC-staff §4 to §7, T35).
import { describe, expect, it } from 'vitest';
import { germanLeave, swedishLeave } from './leave.ts';

describe('Swedish minimum leave (Semesterlag 4 §)', () => {
  it.each([1, 3, 5, 7])('is 25 days on a %i-day week', (workdays) => {
    expect(swedishLeave.minimumDays(workdays)).toBe(25);
  });

  it('is 5 days in a year when the employment starts after 31 August', () => {
    expect(swedishLeave.minimumDays(5, { startsAfterAugust31: true })).toBe(5);
    expect(swedishLeave.minimumDays(5, { startsAfterAugust31: false })).toBe(25);
  });
});

describe('German minimum leave (§ 3 BUrlG)', () => {
  // 24 Werktage on a six-day week, scaled to the person's week: 24 × days / 6.
  it.each([
    [6, 24],
    [5, 20],
    [4, 16],
    [3, 12],
    [1, 4],
    [7, 28],
  ])('is %i days a week → %i days', (workdays, days) => {
    expect(germanLeave.minimumDays(workdays)).toBe(days);
  });

  it('has no late-start rule', () => {
    expect(germanLeave.minimumDays(5, { startsAfterAugust31: true })).toBe(20);
  });
});

describe('the leave year', () => {
  it.each([
    ['2026-03-31', '2025-04-01', '2026-03-31'],
    ['2026-04-01', '2026-04-01', '2027-03-31'],
    ['2026-12-31', '2026-04-01', '2027-03-31'],
    ['2027-01-01', '2026-04-01', '2027-03-31'],
  ] as const)('in Sweden, %s is in %s to %s (Semesterlag 3 §)', (day, start, end) => {
    expect(swedishLeave.yearOf(day)).toEqual({ start, end });
  });

  it.each([
    ['2026-01-01', '2026-01-01', '2026-12-31'],
    ['2026-12-31', '2026-01-01', '2026-12-31'],
    ['2027-01-01', '2027-01-01', '2027-12-31'],
  ] as const)('in Germany, %s is in %s to %s (§ 1 BUrlG)', (day, start, end) => {
    expect(germanLeave.yearOf(day)).toEqual({ start, end });
  });

  it.each([swedishLeave, germanLeave])('takes real dates only', (leave) => {
    expect(() => leave.yearOf('2026-02-30')).toThrow(RangeError);
    expect(() => leave.yearOf('2026-4-1')).toThrow(RangeError);
  });
});

describe('illness during leave', () => {
  it('gives the days back when the employee asks in Sweden (Semesterlag 15 §)', () => {
    expect(swedishLeave.illness.condition).toBe('asks-without-delay');
    expect(swedishLeave.illness.source.title).toContain('15 §');
  });

  it('gives the days back with a doctor’s certificate in Germany (§ 9 BUrlG)', () => {
    expect(germanLeave.illness.condition).toBe('certificate');
    expect(germanLeave.illness.source.url).toContain('burlg/__9');
  });
});

describe('half days', () => {
  it('are the company’s own arrangement in Sweden, where the law counts whole days (3 a §)', () => {
    expect(swedishLeave.wholeDays?.title).toContain('3 a §');
    expect(germanLeave.wholeDays).toBeUndefined();
  });
});

describe('both countries', () => {
  it.each([0, 8, 4.5, Number.NaN])('refuse %d working days a week', (workdays) => {
    expect(() => swedishLeave.minimumDays(workdays)).toThrow(RangeError);
    expect(() => germanLeave.minimumDays(workdays)).toThrow(RangeError);
  });

  it('cite the law', () => {
    expect(swedishLeave.source.title).toContain('Semesterlag');
    expect(germanLeave.source.url).toContain('burlg/__3');
    expect(swedishLeave.yearSource.title).toContain('3 §');
    expect(germanLeave.yearSource.url).toContain('burlg/__1');
  });
});
