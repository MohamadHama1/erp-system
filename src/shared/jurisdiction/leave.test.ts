// Annual leave (SPEC-jurisdiction §8): the least a law gives, in Semesterlag (1977:480) 4 § and
// § 3 BUrlG, the leave year, illness during leave and half days (SPEC-staff §4 to §7, T35), and the
// first year and carrying days over (SPEC-staff §7, T36).
import { describe, expect, it } from 'vitest';
import { germanLeave, swedishLeave } from './leave.ts';

describe('Swedish minimum leave (Semesterlag 4 §)', () => {
  it.each([1, 3, 5, 7])('is 25 days on a %i-day week', (workdays) => {
    expect(swedishLeave.minimumDays(workdays)).toBe(25);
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

describe('the leave year a job starts in', () => {
  // In half days: 50 is 25 days a year.
  it.each([
    ['2026-04-01', 50, 50],
    ['2026-08-31', 50, 50],
    ['2026-09-01', 50, 10],
    ['2026-12-31', 50, 10],
    ['2027-01-01', 50, 10],
    ['2027-03-31', 50, 10],
    ['2027-04-01', 50, 50],
    // A company that gives more a year still owes 5: anything on top is its own decision.
    ['2026-09-01', 60, 10],
  ] as const)(
    'in Sweden, starting %s with %i half days a year gives %i (4 §)',
    (day, yearly, half) => {
      expect(swedishLeave.firstYear.halfDays(yearly, day)).toBe(half);
    },
  );

  it.each([
    ['2026-01-01', 40, 40],
    ['2026-06-30', 40, 40],
    // From 1 July, six months of work can't be complete before the year is over (BAG, 9 AZR 179/15).
    ['2026-07-01', 40, 20], // 6 full months of 20 days: 10
    ['2026-07-02', 40, 17], // 5: 8.33, so 8.5
    ['2026-08-31', 40, 14], // 4: 6.67, so 7
    ['2026-09-01', 40, 14], // 4 as well
    ['2026-09-02', 40, 10], // 3: exactly 5
    ['2026-12-01', 40, 4], // 1: 1.67, so 2
    ['2026-12-02', 40, 0], // no full month
    ['2026-07-01', 52, 26], // the ruling's own case: 26 days a year gave 13
    ['2026-10-01', 60, 16], // 7.5 is half a day, which rounds up to 8 (§ 5 Abs. 2)
    ['2026-11-01', 51, 9], // 4.25, so 4.5
  ] as const)(
    'in Germany, starting %s with %i half days a year gives %i (§ 5 BUrlG)',
    (day, yearly, half) => {
      expect(germanLeave.firstYear.halfDays(yearly, day)).toBe(half);
    },
  );

  it.each([swedishLeave, germanLeave])('takes real dates and whole half days only', (leave) => {
    expect(() => leave.firstYear.halfDays(40, '2026-02-30')).toThrow(RangeError);
    expect(() => leave.firstYear.halfDays(40.5, '2026-09-01')).toThrow(RangeError);
    expect(() => leave.firstYear.halfDays(-1, '2026-09-01')).toThrow(RangeError);
  });
});

describe('days left at the end of a year', () => {
  it('can be saved in Sweden: the paid ones above 20, for five years (18 §)', () => {
    expect(swedishLeave.carryOver).toMatchObject({ rule: 'save-above', days: 20, years: 5 });
  });

  it('carry over in Germany only for pressing reasons, for three months (§ 7 Abs. 3 BUrlG)', () => {
    expect(germanLeave.carryOver).toMatchObject({ rule: 'pressing-reasons', months: 3 });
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
    expect(swedishLeave.firstYear.source.title).toContain('4 §');
    expect(germanLeave.firstYear.source.url).toContain('burlg/__5');
    expect(swedishLeave.carryOver.source.title).toContain('18 §');
    expect(germanLeave.carryOver.source.url).toContain('burlg/__7');
  });
});
