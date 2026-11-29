// Minimum annual leave (SPEC-jurisdiction §8). The `staff` module uses these as the floor; a company
// may give more.
import type { LeaveRules } from './types.ts';

const checked = '2026-11-29';

function checkWorkdays(workdaysPerWeek: number): void {
  if (!Number.isInteger(workdaysPerWeek) || workdaysPerWeek < 1 || workdaysPerWeek > 7) {
    throw new RangeError('Working days a week must be a whole number from 1 to 7.');
  }
}

/**
 * Semesterlag (1977:480) 4 §: 25 days a year, or 5 days in the year an employment starts after
 * 31 August. Semester days count the days the person would have worked, so the week length doesn't
 * change the number.
 */
export const swedishLeave: LeaveRules = {
  minimumDays(workdaysPerWeek, options = {}) {
    checkWorkdays(workdaysPerWeek);
    return options.startsAfterAugust31 === true ? 5 : 25;
  },
  source: {
    title: 'Semesterlag (1977:480), 4 §',
    url: 'https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/semesterlag-1977480_sfs-1977-480/',
    checked,
  },
};

/**
 * § 3 BUrlG: at least 24 Werktage, and Werktage are all days except Sundays and public holidays,
 * so a six-day week. Scaled to the person's week: 24 × days / 6, which is 20 on a five-day week.
 */
export const germanLeave: LeaveRules = {
  minimumDays(workdaysPerWeek) {
    checkWorkdays(workdaysPerWeek);
    return (24 * workdaysPerWeek) / 6;
  },
  source: {
    title: '§ 3 BUrlG (Dauer des Urlaubs)',
    url: 'https://www.gesetze-im-internet.de/burlg/__3.html',
    checked,
  },
};
