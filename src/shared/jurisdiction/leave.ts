// Annual leave (SPEC-jurisdiction §8). The `staff` module uses the minimum as the floor; a company
// may give more. The leave year, illness during leave and half days came with leave requests
// (SPEC-staff §4 to §7, T35).
import { assertIsoDate } from './dated.ts';
import type { IsoDate, LeaveRules, Source } from './types.ts';

const checked = '2026-11-29';
const checkedForRequests = '2026-12-22';

const semesterlag = (paragraph: string, on: IsoDate): Source => ({
  title: `Semesterlag (1977:480), ${paragraph}`,
  url: 'https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/semesterlag-1977480_sfs-1977-480/',
  checked: on,
});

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
  source: semesterlag('4 §', checked),
  // 3 §: from 1 April to 31 March the year after.
  yearOf(day) {
    assertIsoDate(day);
    const year = Number(day.slice(0, 4)) - (day.slice(5) < '04-01' ? 1 : 0);
    return { start: `${year}-04-01`, end: `${year + 1}-03-31` };
  },
  yearSource: semesterlag('3 §', checkedForRequests),
  // 15 §: days of illness during leave don't count, if the employee asks for it without delay.
  illness: { condition: 'asks-without-delay', source: semesterlag('15 §', checkedForRequests) },
  // 3 a §: leave is in whole days.
  wholeDays: semesterlag('3 a §', checkedForRequests),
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
  // § 1: in each calendar year.
  yearOf(day) {
    assertIsoDate(day);
    const year = Number(day.slice(0, 4));
    return { start: `${year}-01-01`, end: `${year}-12-31` };
  },
  yearSource: {
    title: '§ 1 BUrlG (Urlaubsanspruch)',
    url: 'https://www.gesetze-im-internet.de/burlg/__1.html',
    checked: checkedForRequests,
  },
  // § 9: days of illness a doctor's certificate covers don't count as leave.
  illness: {
    condition: 'certificate',
    source: {
      title: '§ 9 BUrlG (Erkrankung während des Urlaubs)',
      url: 'https://www.gesetze-im-internet.de/burlg/__9.html',
      checked: checkedForRequests,
    },
  },
};
