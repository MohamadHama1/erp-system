// Employee profiles (SPEC-staff §3, §11, T34), shared by the browser and the server so both check
// the same rules. The server has the final say (INP-1). The least leave a country's law gives comes
// from `jurisdiction`, so nothing here knows a country's rules (CLAUDE.md).
// Leave is counted in half days, in whole numbers, so nothing is ever rounded (§7).
import { z } from 'zod';
import { optionalPhone, optionalText } from '../fields.ts';
import type { MemberStatus } from '../identity/members.ts';
import type { SessionRole } from '../identity/session.ts';
import { getJurisdiction } from '../jurisdiction/index.ts';
import type { CountryCode } from '../jurisdiction/types.ts';

/** 60 days, the most a profile can have (§3). */
export const maxLeaveHalfDays = 120;

/** Part-timers keep the figures of a five-day week (§7). */
const workdaysPerWeek = 5;

/** The least leave the country's law gives for a year, in half days. */
export function minimumLeaveHalfDays(country: CountryCode): number {
  return getJurisdiction(country).leave.minimumDays(workdaysPerWeek) * 2;
}

/**
 * Someone's leave in a whole year, in half days, from what their profile has: never less than the law
 * gives, also after the company moved to the other country.
 */
export function leaveHalfDaysOf(stored: number | null, country: CountryCode): number {
  return Math.max(stored ?? 0, minimumLeaveHalfDays(country));
}

/**
 * Whose manager someone with each role can be: an Employee's is a Manager or an Owner, a Manager's
 * is an Owner, and an Owner has none. So no two people can end up approving each other (§3).
 */
export const managedRoles: Readonly<Record<SessionRole, readonly SessionRole[]>> = {
  owner: ['manager', 'employee'],
  manager: ['employee'],
  employee: [],
};

/** Whether `manager` can be `person`'s manager right now: the roles fit, and they're not switched off. */
export function mayManage(
  manager: { role: SessionRole; status: MemberStatus },
  person: { role: SessionRole },
): boolean {
  return manager.status === 'active' && managedRoles[manager.role].includes(person.role);
}

/** Years a person can have started in. A slip such as 0204 or 2204 is caught here. */
export const firstStart = '1950-01-01';
export const lastStart = '2100-12-31';
const startDate = z.iso
  .date()
  .refine((day) => day >= firstStart && day <= lastStart, 'range')
  .nullable();

/** A profile as an Owner saves it (`PUT …/staff/:id`). */
export const staffProfileBody = z
  .object({
    phone: optionalPhone,
    position: optionalText(100),
    startDate,
    /** The country's minimum is checked against the company's own country. */
    leaveHalfDays: z.int().min(1).max(maxLeaveHalfDays),
    /** Their manager, by the ID of the manager's membership. */
    managerId: z.uuid().nullable(),
    /** The version the change started from: null before the first save. */
    updatedAt: z.iso.datetime().nullable(),
  })
  .strict();
export type StaffProfileSave = z.input<typeof staffProfileBody>;
export type StaffProfileDetails = Omit<z.output<typeof staffProfileBody>, 'updatedAt'>;

/** A person's own phone number (`PUT …/staff/me/phone`): the one field they change themselves. */
export const ownPhoneBody = z.object({ phone: optionalPhone }).strict();

/** A field's code when only the server can tell what's wrong, or the company's country decides. */
export const belowMinimum = 'below-minimum';
export const notAManager = 'not-a-manager';

/** One person's profile, for whoever may see it (§6). */
export interface StaffProfile {
  /** The membership's ID, as on the members page. */
  id: string;
  userId: string;
  /** The account's own name and email, never copied into the profile. */
  name: string;
  email: string;
  role: SessionRole;
  status: MemberStatus;
  phone: string | null;
  position: string | null;
  /** YYYY-MM-DD. */
  startDate: string | null;
  /** Leave days a year, in half days: never less than the country's minimum. */
  leaveHalfDays: number;
  /** Null when none is set, or when the one that was set can't be their manager any more. */
  manager: { id: string; name: string } | null;
  /** ISO 8601; null until the profile is first saved. */
  updatedAt: string | null;
}

/** `GET …/staff`: the profiles within reach, which is all, the team or their own (§3). */
export interface StaffList {
  people: StaffProfile[];
}

/** Whether the profile says "Needs a manager": until then, the Owners handle their requests (§3). */
export function needsManager(profile: Pick<StaffProfile, 'role' | 'status' | 'manager'>): boolean {
  return profile.role !== 'owner' && profile.status === 'active' && profile.manager === null;
}
