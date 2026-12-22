// The leave form as chosen and typed (SPEC-staff §4, §5, T35), the body it sends, and what it costs.
// Checked and counted with the server's own rules, so a field shows what's wrong, and the form the
// right number of days, before anything is sent. The server's answer has the final say.
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { leftAfter, type YearAfter } from '../../../shared/staff/balance.ts';
import {
  countLeave,
  startOf,
  endOf,
  type DayPart,
  type LeaveCount,
  type LeaveSpan,
} from '../../../shared/staff/day-count.ts';
import {
  leaveBody,
  leaveProblem,
  leaveWindow,
  sickWindow,
  type LeaveContext,
  type LeaveFormContext,
  type LeaveNew,
  type LeaveSend,
  type LeaveType,
} from '../../../shared/staff/leave.ts';
import { fieldCodesOf, type FieldCodes } from '../../lib/field-codes.ts';

export type Portion = 'whole' | DayPart;

export interface LeaveDraft {
  type: LeaveType;
  /** YYYY-MM-DD, or empty. */
  firstDay: string;
  lastDay: string;
  /** How much of the first and the last day, when they're two days. */
  first: 'whole' | 'afternoon';
  last: 'whole' | 'morning';
  /** How much of a single day. */
  single: Portion;
  comment: string;
}

export const emptyDraft = (type: LeaveType): LeaveDraft => ({
  type,
  firstDay: '',
  lastDay: '',
  first: 'whole',
  last: 'whole',
  single: 'whole',
  comment: '',
});

export const isOneDay = ({ firstDay, lastDay }: LeaveDraft) =>
  firstDay !== '' && firstDay === lastDay;

/** The last day follows the first until it's a day of its own after it. */
export function withFirstDay(draft: LeaveDraft, firstDay: string): LeaveDraft {
  const follows = draft.lastDay === '' || draft.lastDay < firstDay;
  return { ...draft, firstDay, lastDay: follows ? firstDay : draft.lastDay };
}

/** Which halves of the first and the last day are off. */
function partsOf(draft: LeaveDraft): Pick<LeaveSpan, 'firstPart' | 'lastPart'> {
  if (draft.type === 'sick') return { firstPart: 'morning', lastPart: 'afternoon' };
  if (!isOneDay(draft)) {
    return {
      firstPart: draft.first === 'afternoon' ? 'afternoon' : 'morning',
      lastPart: draft.last === 'morning' ? 'morning' : 'afternoon',
    };
  }
  return {
    firstPart: draft.single === 'afternoon' ? 'afternoon' : 'morning',
    lastPart: draft.single === 'morning' ? 'morning' : 'afternoon',
  };
}

/** Whether the leave has a half day in it. */
export function hasHalfDay(draft: LeaveDraft): boolean {
  const { firstPart, lastPart } = partsOf(draft);
  return firstPart === 'afternoon' || lastPart === 'morning';
}

/** The body to send, or what's wrong with each field. */
export function leaveBodyOf(
  draft: LeaveDraft,
  context: LeaveContext,
): { body: LeaveNew } | { wrong: FieldCodes } {
  const { type, firstDay, lastDay, comment } = draft;
  const body: LeaveSend =
    type === 'sick'
      ? { type, firstDay, lastDay }
      : { type, firstDay, lastDay, ...partsOf(draft), comment };
  const checked = leaveBody.safeParse(body);
  if (!checked.success) return { wrong: fieldCodesOf(checked.error) };
  const problem = leaveProblem(checked.data, context);
  return problem === undefined
    ? { body: checked.data }
    : { wrong: { [problem.field]: problem.code } };
}

/** The days the date fields offer. */
export function windowOf(type: LeaveType, context: LeaveContext) {
  const { country, today, startDate } = context;
  const whole = leaveWindow(country, today);
  const first = type === 'sick' ? sickWindow(today) : whole;
  const later = (day: IsoDate) =>
    startDate !== null && startDate > day ? (startDate as IsoDate) : day;
  return {
    firstDay: { min: later(first.earliest), max: first.latest },
    lastDay: { min: later(first.earliest), max: whole.latest },
  };
}

/** The days chosen so far, or undefined while they don't make sense. */
export function spanOf(draft: LeaveDraft, context: LeaveContext): LeaveSpan | undefined {
  const { firstDay, lastDay } = draft;
  const { firstDay: from, lastDay: until } = windowOf(draft.type, context);
  // Half-typed years are days too: 0002-02-08 is on its way to 2027. And days only compare as text
  // when their years have four digits: 20270-02-08 would sort before 2028.
  if (firstDay.length !== 10 || lastDay.length !== 10) return undefined;
  if (firstDay < from.min || firstDay > from.max || lastDay > until.max) return undefined;
  const span = {
    firstDay: firstDay as IsoDate,
    lastDay: lastDay as IsoDate,
    ...partsOf(draft),
  };
  return endOf(span) < startOf(span) ? undefined : span;
}

/** What they cost in working days, and the holidays that aren't counted. */
export function costOf(draft: LeaveDraft, context: LeaveContext): LeaveCount | undefined {
  const span = spanOf(draft, context);
  return span === undefined ? undefined : countLeave(span, context);
}

/** What a vacation leaves in each leave year it takes days from (§4). Only vacation takes any. */
export function leftOf(draft: LeaveDraft, context: LeaveFormContext): YearAfter[] {
  const span = draft.type === 'vacation' ? spanOf(draft, context) : undefined;
  return span === undefined
    ? []
    : leftAfter(span, context.balances, context, { sick: context.sick });
}
