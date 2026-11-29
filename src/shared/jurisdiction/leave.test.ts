// Minimum annual leave (SPEC-jurisdiction §8): Semesterlag (1977:480) 4 § and § 3 BUrlG.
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

describe('both countries', () => {
  it.each([0, 8, 4.5, Number.NaN])('refuse %d working days a week', (workdays) => {
    expect(() => swedishLeave.minimumDays(workdays)).toThrow(RangeError);
    expect(() => germanLeave.minimumDays(workdays)).toThrow(RangeError);
  });

  it('cite the law', () => {
    expect(swedishLeave.source.title).toContain('Semesterlag');
    expect(germanLeave.source.url).toContain('burlg/__3');
  });
});
