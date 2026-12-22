// Demo work details for `pnpm db:seed` and the tenancy tests (T34, SPEC-staff §3), for the people of
// both demo companies. All of it is made up (app.md §2): the phone numbers come from the ranges
// Sweden's PTS and Germany's Bundesnetzagentur keep free for films and books.
import { randomUUID } from 'node:crypto';
import { staffProfileBody } from '../../../shared/staff/profile.ts';
import { memberships, staffProfiles } from '../../db/schema/index.ts';
import type { Contact } from '../identity/members.ts';
import type { CompanyScope } from '../identity/scope.ts';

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
