// Annual leave (SPEC-jurisdiction §8). The `staff` module uses the minimum as the floor; a company
// may give more. The leave year, illness during leave and half days came with leave requests
// (SPEC-staff §4 to §7, T35), and the first year and carrying days over with the balance (T36).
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

function checkFirstYear(yearly: number, startDate: IsoDate): void {
  assertIsoDate(startDate);
  if (!Number.isInteger(yearly) || yearly < 0) {
    throw new RangeError('Leave must be a whole number of half days.');
  }
}

/**
 * Semesterlag (1977:480) 4 §: 25 days a year. Semester days count the days the person would have
 * worked, so the week length doesn't change the number.
 */
export const swedishLeave: LeaveRules = {
  minimumDays(workdaysPerWeek) {
    checkWorkdays(workdaysPerWeek);
    return 25;
  },
  source: semesterlag('4 §', checked),
  // 3 §: from 1 April to 31 March the year after.
  yearOf(day) {
    assertIsoDate(day);
    const year = Number(day.slice(0, 4)) - (day.slice(5) < '04-01' ? 1 : 0);
    return { start: `${year}-04-01`, end: `${year + 1}-03-31` };
  },
  yearSource: semesterlag('3 §', checkedForRequests),
  // 4 §: 5 days in the leave year an employment starts in, when that's after 31 August.
  firstYear: {
    halfDays(yearly, startDate) {
      checkFirstYear(yearly, startDate);
      const { start } = swedishLeave.yearOf(startDate);
      return startDate > `${start.slice(0, 4)}-08-31` ? 2 * 5 : yearly;
    },
    source: semesterlag('4 §', checkedForRequests),
  },
  // 18 §: the paid days above 20, taken within five years of the leave year they were saved in.
  carryOver: {
    rule: 'save-above',
    days: 20,
    years: 5,
    source: semesterlag('18 §', checkedForRequests),
  },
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
  // § 5: a twelfth for each full month of the job, when the six months the full leave takes (§ 4)
  // can't be complete before the year is over. Starting on 1 July is already too late (BAG,
  // 9 AZR 179/15). Half a day or more rounds up to a whole one (Abs. 2). The law says nothing about
  // less than that, so it rounds up to a half day here, and nobody gets less than the law gives.
  firstYear: {
    halfDays(yearly, startDate) {
      checkFirstYear(yearly, startDate);
      const month = Number(startDate.slice(5, 7));
      if (month < 7) return yearly;
      // The month that starts on the 1st ends with the year; one that starts later ends after it.
      const fullMonths = 12 - month + (startDate.endsWith('-01') ? 1 : 0);
      // In twenty-fourths of a day, so nothing is lost before it's rounded.
      const parts = yearly * fullMonths;
      const rest = parts % 24;
      const roundedUp = rest === 0 ? 0 : rest < 12 ? 1 : 2;
      return 2 * Math.floor(parts / 24) + roundedUp;
    },
    source: {
      title: '§ 5 BUrlG (Teilurlaub)',
      url: 'https://www.gesetze-im-internet.de/burlg/__5.html',
      checked: checkedForRequests,
    },
  },
  // § 7 Abs. 3: only for the company's or the employee's pressing reasons, and then in the first
  // three months of the next year. A shortened first year's days move there when the employee asks.
  carryOver: {
    rule: 'pressing-reasons',
    months: 3,
    source: {
      title: '§ 7 Abs. 3 BUrlG (Übertragung des Urlaubs)',
      url: 'https://www.gesetze-im-internet.de/burlg/__7.html',
      checked: checkedForRequests,
    },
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
