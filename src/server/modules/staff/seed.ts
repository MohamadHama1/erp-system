// Demo work details, leave and leave adjustments for `pnpm db:seed` and the tenancy tests (T34 to
// T36, SPEC-staff §3, §4, §7), for the people of both demo companies. All of it is made up (app.md
// §2): the phone numbers come from the ranges Sweden's PTS and Germany's Bundesnetzagentur keep free
// for films and books.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { addDays } from '../../../shared/days.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import type { LeaveSpan } from '../../../shared/staff/day-count.ts';
import { leaveDeletedOn, type LeaveStatus, type LeaveType } from '../../../shared/staff/leave.ts';
import { staffProfileBody } from '../../../shared/staff/profile.ts';
import {
  leaveAdjustments,
  leaveRequests,
  memberships,
  staffProfiles,
} from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import type { Contact } from '../identity/members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { demoCompanies } from '../identity/seed.ts';
import { leaveFields } from './leave-fields.ts';

interface DemoProfile {
  phone: string;
  position: string;
  startDate: string;
  /** Leave out for the country's minimum. */
  leaveDays?: number;
  /** Their manager's email. Leave out for an Owner. */
  manager?: string;
}

/** By workspace address, then by email (`demoCompanies`). */
export const demoProfiles: Readonly<Record<string, Readonly<Record<string, DemoProfile>>>> = {
  'nordvik-lund': {
    'astrid.lindqvist@nordvik-lund.example': {
      phone: '070-174 06 31',
      position: 'Verkställande direktör',
      startDate: '2016-04-01',
      leaveDays: 30,
    },
    'johan.ek@nordvik-lund.example': {
      phone: '070-174 06 32',
      position: 'Projektledare',
      startDate: '2018-08-13',
      leaveDays: 28,
      manager: 'astrid.lindqvist@nordvik-lund.example',
    },
    'layla.haddad@nordvik-lund.example': {
      phone: '070-174 06 33',
      position: 'Projektkoordinator',
      startDate: '2023-01-09',
      manager: 'johan.ek@nordvik-lund.example',
    },
    'elin.sandberg@sandberg-redovisning.example': {
      phone: '08-465 004 34',
      position: 'Redovisningskonsult',
      startDate: '2021-10-01',
      manager: 'astrid.lindqvist@nordvik-lund.example',
    },
  },
  'bergmann-haustechnik': {
    'katrin.bergmann@bergmann-haustechnik.example': {
      phone: '030 23125 041',
      position: 'Geschäftsführerin',
      startDate: '2012-02-01',
      leaveDays: 30,
    },
    'lukas.weber@bergmann-haustechnik.example': {
      phone: '0171 3920042',
      position: 'Kundendienstleiter',
      startDate: '2017-05-02',
      leaveDays: 28,
      manager: 'katrin.bergmann@bergmann-haustechnik.example',
    },
    'mehmet.yilmaz@bergmann-haustechnik.example': {
      phone: '0171 3920043',
      position: 'Anlagenmechaniker SHK',
      startDate: '2022-09-01',
      leaveDays: 25.5,
      manager: 'lukas.weber@bergmann-haustechnik.example',
    },
    'sabine.krueger@krueger-steuerberatung.example': {
      phone: '030 23125 044',
      position: 'Steuerberaterin',
      startDate: '2020-01-15',
      manager: 'katrin.bergmann@bergmann-haustechnik.example',
    },
  },
};

/**
 * Gives a demo company's people their work details. Safe to run again: a company that has any is
 * left as it is. Returns how many were created.
 */
export async function seedDemoProfiles(
  scope: CompanyScope,
  /** The members' names and emails, from identity. */
  contacts: (userIds: readonly string[]) => Promise<Map<string, Contact>>,
  workspace: string,
  now = new Date(),
): Promise<number> {
  const demo = demoProfiles[workspace] ?? {};
  if ((await scope.count(staffProfiles)) > 0) return 0;
  const members = await scope.select({ userId: memberships.userId }).from(memberships);
  const people = await contacts(members.map((member) => member.userId));
  const idOf = new Map([...people].map(([id, { email }]) => [email, id]));

  const rows = Object.entries(demo).flatMap(([email, { leaveDays, manager, ...details }]) => {
    const userId = idOf.get(email);
    if (userId === undefined) return [];
    // Checked as a save would be.
    const { phone, position, startDate } = staffProfileBody
      .pick({ phone: true, position: true, startDate: true })
      .parse(details);
    return {
      id: randomUUID(),
      userId,
      phone,
      position,
      startDate,
      leaveHalfDays: leaveDays === undefined ? null : leaveDays * 2,
      managerUserId: manager === undefined ? null : (idOf.get(manager) ?? null),
      createdAt: now,
      updatedAt: now,
    };
  });
  if (rows.length > 0) await scope.insert(staffProfiles).values(rows);
  return rows.length;
}

interface DemoLeave {
  /** Whose it is, by email. */
  who: string;
  type: LeaveType;
  status: LeaveStatus;
  /** Which week it starts in, counted from this one, and its working days in it. */
  week: number;
  from: Weekday;
  to: Weekday;
  /** In which week it ends, when that's a later one. */
  untilWeek?: number;
  /** Starts at midday, or ends there. */
  half?: 'first' | 'last';
  comment?: string;
  note?: string;
}

const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri'] as const;
type Weekday = (typeof weekdays)[number];

/**
 * Leave around the day it's seeded, so there's always some waiting, some to come and some past. Each
 * covers at least four weekdays, so there's work in it even at Christmas.
 */
export const demoLeave: Readonly<Record<string, readonly DemoLeave[]>> = {
  'nordvik-lund': [
    {
      who: 'layla.haddad@nordvik-lund.example',
      type: 'vacation',
      status: 'pending',
      week: 5,
      from: 'mon',
      to: 'fri',
      comment: 'Fjällen med familjen.',
    },
    {
      who: 'layla.haddad@nordvik-lund.example',
      type: 'sick',
      status: 'approved',
      week: -3,
      from: 'mon',
      to: 'thu',
    },
    {
      who: 'layla.haddad@nordvik-lund.example',
      type: 'vacation',
      status: 'rejected',
      week: 2,
      from: 'mon',
      to: 'thu',
      note: 'Vi lämnar över ett projekt den veckan. Kan du ta veckan efter?',
    },
    {
      who: 'johan.ek@nordvik-lund.example',
      type: 'special',
      status: 'pending',
      week: 3,
      from: 'tue',
      to: 'fri',
      half: 'first',
      comment: 'Flytt.',
    },
    {
      who: 'elin.sandberg@sandberg-redovisning.example',
      type: 'vacation',
      status: 'approved',
      week: 5,
      from: 'wed',
      to: 'tue',
      untilWeek: 6,
    },
    {
      who: 'astrid.lindqvist@nordvik-lund.example',
      type: 'vacation',
      status: 'approved',
      week: 8,
      from: 'mon',
      to: 'fri',
    },
  ],
  'bergmann-haustechnik': [
    {
      who: 'mehmet.yilmaz@bergmann-haustechnik.example',
      type: 'vacation',
      status: 'pending',
      week: 4,
      from: 'mon',
      to: 'fri',
      untilWeek: 5,
      comment: 'Besuch bei meinen Eltern.',
    },
    {
      who: 'mehmet.yilmaz@bergmann-haustechnik.example',
      type: 'sick',
      status: 'approved',
      week: -2,
      from: 'mon',
      to: 'thu',
    },
    {
      who: 'lukas.weber@bergmann-haustechnik.example',
      type: 'vacation',
      status: 'approved',
      week: 6,
      from: 'tue',
      to: 'fri',
      half: 'last',
    },
    {
      who: 'sabine.krueger@krueger-steuerberatung.example',
      type: 'unpaid',
      status: 'cancelled',
      week: 2,
      from: 'tue',
      to: 'fri',
    },
    {
      who: 'katrin.bergmann@bergmann-haustechnik.example',
      type: 'vacation',
      status: 'approved',
      week: 9,
      from: 'mon',
      to: 'fri',
    },
  ],
};

/** The days a demo leave falls on, when it's seeded on `today`. */
export function demoSpan(leave: DemoLeave, today: IsoDate): LeaveSpan {
  const weekday = new Date(today).getUTCDay() || 7; // Monday 1 to Sunday 7
  const monday = addDays(today, 1 - weekday);
  const dayOf = (week: number, day: Weekday) => addDays(monday, week * 7 + weekdays.indexOf(day));
  return {
    firstDay: dayOf(leave.week, leave.from),
    firstPart: leave.half === 'first' ? 'afternoon' : 'morning',
    lastDay: dayOf(leave.untilWeek ?? leave.week, leave.to),
    lastPart: leave.half === 'last' ? 'morning' : 'afternoon',
  };
}

/**
 * Gives a demo company's people some leave, decided by their manager. Runs after their work details.
 * Safe to run again: a company that has any is left as it is. Returns how many were created.
 */
export async function seedDemoLeave(
  scope: CompanyScope,
  cipher: FieldCipher,
  contacts: (userIds: readonly string[]) => Promise<Map<string, Contact>>,
  workspace: string,
  now = new Date(),
): Promise<number> {
  const country = demoCompanies.find((company) => company.slug === workspace)?.country;
  if (country === undefined || (await scope.count(leaveRequests)) > 0) return 0;
  const members = await scope
    .select({
      companyId: memberships.companyId,
      userId: memberships.userId,
      managerUserId: staffProfiles.managerUserId,
    })
    .from(memberships)
    .leftJoin(staffProfiles, eq(staffProfiles.userId, memberships.userId));
  const people = await contacts(members.map((member) => member.userId));
  const memberOf = new Map(members.map((one) => [people.get(one.userId)?.email, one]));
  const fields = leaveFields(cipher);
  const today = now.toISOString().slice(0, 10) as IsoDate;

  const rows = (demoLeave[workspace] ?? []).flatMap((leave) => {
    const person = memberOf.get(leave.who);
    if (person === undefined) return [];
    const at = { id: randomUUID(), companyId: person.companyId };
    const span = demoSpan(leave, today);
    // Sick leave and an Owner's own need no decision, so nobody made one.
    const decided =
      leave.status !== 'pending' && leave.type !== 'sick' && person.managerUserId !== null;
    // Asked for two weeks ago, and sick leave on its first day.
    const sent =
      leave.type === 'sick'
        ? new Date(`${span.firstDay}T07:00:00.000Z`)
        : new Date(now.getTime() - 14 * 86_400_000);
    return {
      id: at.id,
      userId: person.userId,
      type: fields.sealType(at, leave.type),
      ...span,
      comment: fields.sealText(at, 'comment', leave.comment ?? null),
      decisionNote: fields.sealText(at, 'decision_note', leave.note ?? null),
      status: leave.status,
      decidedBy: decided ? person.managerUserId : null,
      decidedAt: decided ? now : null,
      deleteOn: leaveDeletedOn(span.lastDay, country),
      createdAt: sent,
      updatedAt: decided ? now : sent,
    };
  });
  if (rows.length > 0) await scope.insert(leaveRequests).values(rows);
  return rows.length;
}

/** Days an Owner added to this leave year, by the person's email: saved ones, or carried over. */
export const demoAdjustments: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  'nordvik-lund': {
    'layla.haddad@nordvik-lund.example': 3,
    'johan.ek@nordvik-lund.example': 1.5,
  },
  'bergmann-haustechnik': { 'mehmet.yilmaz@bergmann-haustechnik.example': 2 },
};

/**
 * Gives some of a demo company's people days on top for the leave year it is now. Safe to run again:
 * a company that has any is left as it is. Returns how many were created.
 */
export async function seedDemoAdjustments(
  scope: CompanyScope,
  contacts: (userIds: readonly string[]) => Promise<Map<string, Contact>>,
  workspace: string,
  now = new Date(),
): Promise<number> {
  const country = demoCompanies.find((company) => company.slug === workspace)?.country;
  if (country === undefined || (await scope.count(leaveAdjustments)) > 0) return 0;
  const members = await scope.select({ userId: memberships.userId }).from(memberships);
  const people = await contacts(members.map((member) => member.userId));
  const today = now.toISOString().slice(0, 10) as IsoDate;
  const yearStart = getJurisdiction(country).leave.yearOf(today).start;

  const rows = [...people].flatMap(([userId, { email }]) => {
    const days = demoAdjustments[workspace]?.[email];
    if (days === undefined) return [];
    return { id: randomUUID(), userId, yearStart, halfDays: days * 2, updatedAt: now };
  });
  if (rows.length > 0) await scope.insert(leaveAdjustments).values(rows);
  return rows.length;
}
