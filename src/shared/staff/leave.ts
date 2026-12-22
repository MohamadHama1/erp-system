// Leave requests and sick leave (SPEC-staff §4, §5, §10, §11, T35), shared by the browser and the
// server so both check the same rules. The server has the final say (INP-1).
// - Sick leave has its dates and nothing else: there's no field for a reason or a comment, so nothing
//   about an illness can be sent, let alone stored (§5.1).
// - Whose leave it is comes from the session, never from the request.
// - What a country's law says about leave comes from `jurisdiction` (CLAUDE.md).
import { z } from 'zod';
import { addDays, addYears } from '../days.ts';
import { optionalLines } from '../fields.ts';
import { getJurisdiction } from '../jurisdiction/index.ts';
import type { CountryCode, IsoDate } from '../jurisdiction/types.ts';
import type { LeaveAction } from './approval.ts';
import type { LeaveBalance, YearAfter } from './balance.ts';
import {
  countLeave,
  dayParts,
  endOf,
  startOf,
  type HolidaysOf,
  type LeaveSpan,
} from './day-count.ts';

/** The types someone asks for. Being ill isn't asked for, it's reported (§5.2). */
export const askedTypes = ['vacation', 'special', 'unpaid'] as const;
export type AskedType = (typeof askedTypes)[number];
export type LeaveType = AskedType | 'sick';

export const leaveStatuses = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type LeaveStatus = (typeof leaveStatuses)[number];

/** The longest comment, and the longest note with a rejection (§4). */
export const maxLeaveText = 300;
/** Requests per page (§11). */
export const leavePageSize = 20;

const day = z.iso.date().transform((text) => text as IsoDate);
const leaveText = optionalLines(maxLeaveText);

const askBody = z
  .object({
    type: z.enum(askedTypes),
    firstDay: day,
    firstPart: z.enum(dayParts),
    lastDay: day,
    lastPart: z.enum(dayParts),
    comment: leaveText,
  })
  .strict();
const sickBody = z.object({ type: z.literal('sick'), firstDay: day, lastDay: day }).strict();

/** `POST …/leave`: asks for leave, or reports sick. */
export const leaveBody = z.discriminatedUnion('type', [askBody, sickBody]);
export type LeaveSend = z.input<typeof leaveBody>;
export type LeaveNew = z.output<typeof leaveBody>;

/** `POST …/leave/:id/decision`, for a request that's still waiting. Only a rejection has a note. */
export const decisionBody = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('approved') }).strict(),
  z.object({ decision: z.literal('rejected'), note: leaveText }).strict(),
]);
export type LeaveDecision = z.output<typeof decisionBody>;

/** `POST …/leave/:id/cancel`, with the status it had when they decided to. */
export const cancelBody = z.object({ status: z.enum(['pending', 'approved']) }).strict();

/** `POST …/leave/:id/last-day`: sick leave's new last day, and the one it had. */
export const lastDayBody = z.object({ from: day, to: day }).strict();

export const leaveParams = z
  .object({ workspace: z.string().min(3).max(40), id: z.uuid() })
  .strict();

/** `GET …/leave`. `person` is a membership's ID, for one person's leave in the team's. */
export const leaveListQuery = z
  .object({
    view: z.enum(['mine', 'team']).default('mine'),
    status: z.enum(leaveStatuses).optional(),
    person: z.uuid().optional(),
    page: z
      .string()
      .regex(/^[1-9]\d{0,5}$/)
      .default('1')
      .transform(Number),
  })
  .strict()
  .refine((query) => query.view === 'team' || query.person === undefined, {
    path: ['person'],
    message: 'own',
  });
export type LeaveListQuery = z.output<typeof leaveListQuery>;

/** The half days a request covers. Sick leave is in whole days. */
export function spanOf(leave: LeaveNew): LeaveSpan {
  const { firstDay, lastDay } = leave;
  const { firstPart, lastPart } =
    leave.type === 'sick' ? ({ firstPart: 'morning', lastPart: 'afternoon' } as const) : leave;
  return { firstDay, firstPart, lastDay, lastPart };
}

/** Leave is deleted this many years after the end of the leave year it ended in (§10). */
const keptYears = 2;

/** The first day leave that ended on `lastDay` is no longer kept. */
export function leaveDeletedOn(lastDay: IsoDate, country: CountryCode): IsoDate {
  const { end } = getJurisdiction(country).leave.yearOf(lastDay);
  return addYears(addDays(end, 1), keptYears);
}

/**
 * The days leave can be on: from the oldest leave year the app still keeps, to the end of the next
 * one (§4).
 */
export function leaveWindow(
  country: CountryCode,
  today: IsoDate,
): { earliest: IsoDate; latest: IsoDate } {
  const rules = getJurisdiction(country).leave;
  const { start, end } = rules.yearOf(today);
  return { earliest: addYears(start, -keptYears), latest: rules.yearOf(addDays(end, 1)).end };
}

/** Sick leave is reported from up to 14 days ago to tomorrow (§5.2). */
export function sickWindow(today: IsoDate): { earliest: IsoDate; latest: IsoDate } {
  return { earliest: addDays(today, -14), latest: addDays(today, 1) };
}

/** What a request's days are checked with. */
export interface LeaveContext extends HolidaysOf {
  /** The person's first day at work, when their profile has it. */
  readonly startDate: string | null;
  /** The day it is at the company. */
  readonly today: IsoDate;
}

/** `GET …/leave/new`: what the form counts and checks with, and who decides. */
export interface LeaveFormContext extends LeaveContext {
  /** The person's manager, or null when it's up to the Owners. */
  readonly manager: string | null;
  /** Their balance in each leave year the app counts, and the sick leave that gives days back (T36). */
  readonly balances: readonly LeaveBalance[];
  readonly sick: readonly LeaveSpan[];
}

/** Why a request is refused, as a code next to the field that has to change. */
export interface LeaveProblem {
  readonly field: 'firstDay' | 'lastDay';
  readonly code:
    | 'before-first'
    | 'before-start'
    | 'too-early'
    | 'too-late'
    | 'sick-too-early'
    | 'sick-too-late'
    | 'no-working-day';
}

const problem = (field: LeaveProblem['field'], code: LeaveProblem['code']) => ({ field, code });

/** What's wrong with a request's days (§4, §5.2), or undefined when it can be sent. */
export function leaveProblem(leave: LeaveNew, context: LeaveContext): LeaveProblem | undefined {
  const { country, startDate, today } = context;
  const span = spanOf(leave);
  const { firstDay, lastDay } = span;
  const { earliest, latest } = leaveWindow(country, today);
  if (endOf(span) < startOf(span)) return problem('lastDay', 'before-first');
  if (leave.type === 'sick') {
    const sick = sickWindow(today);
    if (firstDay < sick.earliest) return problem('firstDay', 'sick-too-early');
    if (firstDay > sick.latest) return problem('firstDay', 'sick-too-late');
  }
  if (startDate !== null && firstDay < startDate) return problem('firstDay', 'before-start');
  if (firstDay < earliest) return problem('firstDay', 'too-early');
  if (lastDay > latest) return problem('lastDay', 'too-late');
  // Only now are the days known to be ones the holidays are calculated for.
  if (countLeave(span, context).halfDays === 0) return problem('firstDay', 'no-working-day');
  return undefined;
}

/** What's wrong with a new last day for sick leave (§5.2), or undefined when it can move there. */
export function lastDayProblem(
  span: LeaveSpan,
  lastDay: IsoDate,
  { today, ...holidaysOf }: HolidaysOf & Pick<LeaveContext, 'today'>,
): LeaveProblem | undefined {
  if (lastDay < span.firstDay) return problem('lastDay', 'before-first');
  if (lastDay > leaveWindow(holidaysOf.country, today).latest) {
    return problem('lastDay', 'too-late');
  }
  const { halfDays } = countLeave({ ...span, lastDay }, holidaysOf);
  return halfDays === 0 ? problem('lastDay', 'no-working-day') : undefined;
}

/** One request in a list, for the person and whoever may see it (§6). */
export interface LeaveItem extends LeaveSpan {
  id: string;
  /** Whose it is, by their membership's ID. */
  person: { id: string; name: string };
  mine: boolean;
  type: LeaveType;
  status: LeaveStatus;
  /** What it costs in working time, in half days. */
  halfDays: number;
}

/** `GET …/leave`. */
export interface LeavePage {
  items: LeaveItem[];
  /** How many there are in all pages. */
  total: number;
  page: number;
}

/** When someone is away, without why: all that anyone but §6's readers ever gets. */
export interface AwayPerson extends LeaveSpan {
  name: string;
}

/** `GET …/leave/:id`: the whole request. */
export interface LeaveDetail extends LeaveItem {
  comment: string | null;
  decisionNote: string | null;
  /** ISO 8601. */
  createdAt: string;
  /**
   * Who last decided it, cancelled it or moved its last day, and when. A name of null is someone
   * who has been deleted since. Null while nobody has.
   */
  changed: { by: string | null; at: string } | null;
  /** What the reader may do with it now. */
  actions: LeaveAction[];
  /** For sick leave: the half days of approved vacation it falls on, which go back (§5.3). */
  onVacation: number;
  /** For vacation that waits: what each leave year it's in has left once it's approved. */
  afterwards: YearAfter[] | null;
  /** For whoever decides it: who else they manage is away on those days, the first ones to leave first. */
  alsoAway: { people: AwayPerson[]; total: number } | null;
}
