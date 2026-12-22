// The leave balance's data (SPEC-staff §7, §11, T36): what it's counted from, and the adjustment an
// Owner makes to a leave year. The count itself is shared with the browser (shared/staff/balance.ts).
// - Whoever asks must be within reach of the person already (reach.ts): a balance says when someone
//   was ill, as sick leave gives vacation days back.
// - Setting an adjustment locks the company's row first, as deletions do, so the two take turns. It
//   names the number it started from, so two Owners can't undo each other's without noticing.
import { randomUUID } from 'node:crypto';
import { and, eq, gte, inArray, lte } from 'drizzle-orm';
import { dayIn } from '../../../shared/days.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { CountryCode, IsoDate } from '../../../shared/jurisdiction/types.ts';
import {
  balanceIn,
  leaveYears,
  sickLeaveIn,
  yearNumber,
  type AdjustmentChange,
  type LeaveBalance,
} from '../../../shared/staff/balance.ts';
import type { HolidaysOf, LeaveSpan } from '../../../shared/staff/day-count.ts';
import { leaveHalfDaysOf } from '../../../shared/staff/profile.ts';
import { retryOnClash } from '../../db/batches.ts';
import {
  leaveAdjustments,
  leaveRequests,
  memberships,
  staffProfiles,
} from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import type { CompanyTransaction } from '../identity/company-record.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { leaveFields } from './leave-fields.ts';

/** Whose balance it is, as `staff_profiles` has them: empty without a profile. */
export interface BalancePerson {
  readonly userId: string;
  readonly startDate: string | null;
  readonly leaveHalfDays: number | null;
}

export interface Balances {
  /** Every leave year the app counts, the oldest first. */
  readonly balances: LeaveBalance[];
  /** The person's sick leave in them, whose days don't count as vacation (§5.3). */
  readonly sick: LeaveSpan[];
}

export const todayAt = (country: CountryCode, now: Date): IsoDate =>
  dayIn(getJurisdiction(country).timeZone, now);

/** Reads one person's balances, counted with the company's own holidays. */
export function balanceReader(cipher: FieldCipher) {
  const fields = leaveFields(cipher);

  return async function readBalances(
    scope: CompanyScope,
    person: BalancePerson,
    holidaysOf: HolidaysOf,
    today: IsoDate,
  ): Promise<Balances> {
    const { country } = holidaysOf;
    const startDate = person.startDate as IsoDate | null;
    const years = leaveYears(country, today, startDate);
    const [first, last] = [years[0], years.at(-1)];
    if (first === undefined || last === undefined) return { balances: [], sick: [] };
    const [rows, adjusted] = await Promise.all([
      scope
        .select()
        .from(leaveRequests)
        .where(
          and(
            eq(leaveRequests.userId, person.userId),
            inArray(leaveRequests.status, ['pending', 'approved']),
            lte(leaveRequests.firstDay, last.end),
            gte(leaveRequests.lastDay, first.start),
          ),
        ),
      scope.select().from(leaveAdjustments).where(eq(leaveAdjustments.userId, person.userId)),
    ]);
    const leave = rows.map((row) => ({
      type: fields.openType(row),
      status: row.status,
      firstDay: row.firstDay,
      firstPart: row.firstPart,
      lastDay: row.lastDay,
      lastPart: row.lastPart,
    }));
    const terms = {
      yearly: leaveHalfDaysOf(person.leaveHalfDays, country),
      startDate,
      adjustments: Object.fromEntries(adjusted.map((row) => [row.yearStart, row.halfDays])),
      leave,
    };
    return {
      balances: years.map((year) => balanceIn(year, terms, holidaysOf)),
      sick: sickLeaveIn(leave).map(({ firstDay, firstPart, lastDay, lastPart }) => ({
        firstDay,
        firstPart,
        lastDay,
        lastPart,
      })),
    };
  };
}

export type AdjustProblem = 'not-found' | 'no-such-year' | 'changed-meanwhile';

/** Sets a person's adjustment for one leave year. Says whether that changed anything. */
export function adjustmentWriter(transaction: CompanyTransaction) {
  return (
    companyId: string,
    memberId: string,
    { year, from, to }: AdjustmentChange,
    now: Date,
  ): Promise<{ userId: string; changed: boolean } | AdjustProblem> =>
    retryOnClash(() =>
      transaction(companyId, async (scope, { country }) => {
        const [person] = await scope
          .select({ userId: memberships.userId, startDate: staffProfiles.startDate })
          .from(memberships)
          .leftJoin(staffProfiles, eq(staffProfiles.userId, memberships.userId))
          .where(eq(memberships.id, memberId));
        if (person === undefined) return 'not-found';
        const { userId } = person;
        const leaveYear = leaveYears(
          country,
          todayAt(country, now),
          person.startDate as IsoDate | null,
        ).find((one) => yearNumber(one) === year);
        if (leaveYear === undefined) return 'no-such-year';

        const which = and(
          eq(leaveAdjustments.userId, userId),
          eq(leaveAdjustments.yearStart, leaveYear.start),
        );
        const [row] = await scope.select().from(leaveAdjustments).where(which);
        if ((row?.halfDays ?? 0) !== from) return 'changed-meanwhile';
        if (from === to) return { userId, changed: false };
        if (to === 0) {
          await scope.delete(leaveAdjustments).where(which);
        } else if (row === undefined) {
          await scope.insert(leaveAdjustments).values({
            id: randomUUID(),
            userId,
            yearStart: leaveYear.start,
            halfDays: to,
            updatedAt: now,
          });
        } else {
          await scope.update(leaveAdjustments).set({ halfDays: to, updatedAt: now }).where(which);
        }
        return { userId, changed: true };
      }),
    );
}
