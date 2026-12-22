// The leave balance (SPEC-staff §7, T36), shared by the forms and the server so the two can't
// disagree. The server's decides.
// - Days left = the year's days + the Owner's adjustment − approved vacation. Requests that wait are
//   counted beside it. Only vacation uses days, and days of illness during it are given back (§5.3).
// - Leave across two leave years is split between them.
// - What a year gives, and what the first one gives, are the country's (`jurisdiction`).
// All of it in half days, in whole numbers.
import { z } from 'zod';
import { addDays } from '../days.ts';
import { getJurisdiction } from '../jurisdiction/index.ts';
import type { CountryCode, IsoDate, LeaveYear } from '../jurisdiction/types.ts';
import { countLeave, sharedPart, type HolidaysOf, type LeaveSpan } from './day-count.ts';
import { leaveWindow, type LeaveStatus, type LeaveType } from './leave.ts';
import type { StaffProfile } from './profile.ts';

/** 60 days, the most an Owner can add or take off (§9). */
export const maxAdjustmentHalfDays = 120;
const adjustmentHalfDays = z.int().min(-maxAdjustmentHalfDays).max(maxAdjustmentHalfDays);

/** `PUT …/staff/:id/adjustment`: a leave year by the year it starts in, its adjustment and the one it had. */
export const adjustmentBody = z
  .object({
    year: z.int().min(1).max(9999),
    from: adjustmentHalfDays,
    to: adjustmentHalfDays,
  })
  .strict();
export type AdjustmentChange = z.output<typeof adjustmentBody>;

/** `GET …/staff/:id`: the leave year to show, this one when it's left out. */
export const balanceQuery = z
  .object({
    year: z
      .string()
      .regex(/^\d{4}$/)
      .transform(Number)
      .optional(),
  })
  .strict();

/** A leave year's code when the app doesn't count it: too old, too far ahead, or before the job. */
export const noSuchYear = 'no-such-year';

/** One leave, as the balance counts it. */
export interface CountedLeave extends LeaveSpan {
  readonly type: LeaveType;
  readonly status: LeaveStatus;
}

/** What a person's balance is counted from. */
export interface BalanceTerms {
  /** Their leave in a whole year, never less than the country's minimum. */
  readonly yearly: number;
  /** Their first day at work, when their profile has it. */
  readonly startDate: IsoDate | null;
  /** What an Owner added or took off, by the first day of the leave year. */
  readonly adjustments: Readonly<Record<string, number>>;
  readonly leave: readonly CountedLeave[];
}

/** One leave year's balance, in half days. */
export interface LeaveBalance {
  year: LeaveYear;
  /** What the year gives: less in the year the job starts, and nothing before it. */
  entitled: number;
  adjustment: number;
  /** Approved vacation, also what's still to come. */
  approved: number;
  /** Vacation that waits for an answer. It isn't taken off. */
  pending: number;
  /** Below zero when more is approved than there is. */
  left: number;
}

/** The calendar year a leave year starts in, which names it. */
export const yearNumber = ({ start }: LeaveYear) => Number(start.slice(0, 4));

/**
 * The leave years the app counts: those it still keeps the leave of, this one and the next (§4), from
 * the one the job starts in. This one and the next are always there.
 */
export function leaveYears(
  country: CountryCode,
  today: IsoDate,
  startDate: IsoDate | null,
): LeaveYear[] {
  const { leave } = getJurisdiction(country);
  const { earliest, latest } = leaveWindow(country, today);
  const years: LeaveYear[] = [];
  for (let day = earliest; day <= latest; day = addDays(leave.yearOf(day).end, 1)) {
    const year = leave.yearOf(day);
    if (year.end >= today || startDate === null || year.end >= startDate) years.push(year);
  }
  return years;
}

function entitledIn(year: LeaveYear, terms: BalanceTerms, country: CountryCode): number {
  const { yearly, startDate } = terms;
  if (startDate === null || startDate < year.start) return yearly;
  if (startDate > year.end) return 0;
  return getJurisdiction(country).leave.firstYear.halfDays(yearly, startDate);
}

/** The vacation days a span takes from a leave year, without those the person was ill on. */
function takenFrom(
  year: LeaveYear,
  vacation: LeaveSpan,
  sick: readonly LeaveSpan[],
  holidaysOf: HolidaysOf,
): number {
  const cost = (span: LeaveSpan | undefined) =>
    span === undefined ? 0 : countLeave(span, holidaysOf).halfDays;
  const inYear = sharedPart(vacation, {
    firstDay: year.start,
    firstPart: 'morning',
    lastDay: year.end,
    lastPart: 'afternoon',
  });
  if (inYear === undefined) return 0;
  // No two sick reports share a day, so none is given back twice.
  return sick.reduce((left, ill) => left - cost(sharedPart(inYear, ill)), cost(inYear));
}

/** Sick leave that stands, whose days don't count as vacation. */
export const sickLeaveIn = (leave: readonly CountedLeave[]) =>
  leave.filter((one) => one.type === 'sick' && one.status === 'approved');

export function balanceIn(
  year: LeaveYear,
  terms: BalanceTerms,
  holidaysOf: HolidaysOf,
): LeaveBalance {
  const sick = sickLeaveIn(terms.leave);
  const vacation = (status: LeaveStatus) =>
    terms.leave
      .filter((one) => one.type === 'vacation' && one.status === status)
      .reduce((sum, one) => sum + takenFrom(year, one, sick, holidaysOf), 0);

  const entitled = entitledIn(year, terms, holidaysOf.country);
  const adjustment = terms.adjustments[year.start] ?? 0;
  const approved = vacation('approved');
  return {
    year,
    entitled,
    adjustment,
    approved,
    pending: vacation('pending'),
    left: entitled + adjustment - approved,
  };
}

/** A leave year's days left once one more vacation is approved, and what else waits beside it. */
export interface YearAfter {
  year: LeaveYear;
  left: number;
  waiting: number;
}

/**
 * What a vacation leaves in each leave year it takes days from (§4). `isWaiting` is for a request
 * that's already sent, which the balances then count among those that wait.
 */
export function leftAfter(
  vacation: LeaveSpan,
  balances: readonly LeaveBalance[],
  holidaysOf: HolidaysOf,
  { sick = [], isWaiting = false }: { sick?: readonly LeaveSpan[]; isWaiting?: boolean } = {},
): YearAfter[] {
  return balances.flatMap(({ year, left, pending }) => {
    const taken = takenFrom(year, vacation, sick, holidaysOf);
    if (taken === 0) return [];
    return [{ year, left: left - taken, waiting: isWaiting ? pending - taken : pending }];
  });
}

/** One person's balance for one leave year, with what the page shows around it (§7, §13). */
export interface PersonBalance extends LeaveBalance {
  /** What was left of the leave year before. Null when the app doesn't count that one. */
  leftBefore: number | null;
  /** The leave years to choose from, the oldest first. */
  years: LeaveYear[];
}

/** `GET …/staff/:id` and `PUT …/staff/:id/adjustment`: the profile with its balance. */
export interface StaffMember extends StaffProfile {
  balance: PersonBalance;
}

/** The balance to show: the year asked for, or the one `today` is in. Undefined when it isn't counted. */
export function personBalance(
  balances: readonly LeaveBalance[],
  asked: number | undefined,
  today: IsoDate,
): PersonBalance | undefined {
  const at = balances.findIndex(({ year }) =>
    asked === undefined ? year.start <= today && today <= year.end : yearNumber(year) === asked,
  );
  const balance = balances[at];
  if (balance === undefined) return undefined;
  return {
    ...balance,
    leftBefore: balances[at - 1]?.left ?? null,
    years: balances.map(({ year }) => year),
  };
}
