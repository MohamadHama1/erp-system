// The staff module's personal data (SPEC-staff §10, SPEC-privacy §4, T34): the work details of the
// company's members.
// - A person's own export has their profile, and how many people they're the manager of: who those
//   are is about them.
// - Deleting a person deletes their profile. Where they were someone's manager, the link is emptied,
//   and that profile says "Needs a manager".
import { eq } from 'drizzle-orm';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { minimumLeaveHalfDays } from '../../../shared/staff/profile.ts';
import { staffProfiles } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Described, Outcome, PersonalDataHandler, Subject } from '../privacy/types.ts';

const about = {
  all: {
    en: 'Each member’s work details: phone, position, start date, leave days a year and manager. Members and managers are named by the member_id in identity/members.csv. A member who isn’t here has no details saved yet.',
    sv: 'Varje medlems anställningsuppgifter: telefon, befattning, startdatum, semesterdagar per år och chef. Medlemmar och chefer anges med member_id från identity/members.csv. En medlem som inte finns här har inga sparade uppgifter än.',
    de: 'Die Arbeitsdaten jedes Mitglieds: Telefon, Position, Eintrittsdatum, Urlaubstage pro Jahr und vorgesetzte Person. Alle sind mit der member_id aus identity/members.csv angegeben. Wer hier fehlt, hat noch keine gespeicherten Daten.',
    ar: 'بيانات عمل كل عضو: الهاتف والمنصب وتاريخ البدء وأيام الإجازة في السنة والمدير. يُشار إلى الأعضاء والمديرين بالمعرّف member_id الموجود في identity/members.csv. العضو غير الموجود هنا لم تُحفظ له بيانات بعد.',
  },
  one: {
    en: 'Their work details: phone, position, start date, leave days a year, their manager’s ID, and how many people they are the manager of.',
    sv: 'Personens anställningsuppgifter: telefon, befattning, startdatum, semesterdagar per år, chefens ID och hur många personen är chef för.',
    de: 'Die Arbeitsdaten der Person: Telefon, Position, Eintrittsdatum, Urlaubstage pro Jahr, die ID der vorgesetzten Person und wie vielen Personen sie selbst vorgesetzt ist.',
    ar: 'بيانات عمل الشخص: الهاتف والمنصب وتاريخ البدء وأيام الإجازة في السنة ومعرّف مديره وعدد الأشخاص الذين يديرهم.',
  },
} satisfies Record<string, Described>;

type Row = typeof staffProfiles.$inferSelect;

/** A profile as the exports give it, with the leave in days and the minimum filled in. */
function exported(row: Row, country: CountryCode) {
  return {
    phone: row.phone,
    position: row.position,
    startDate: row.startDate,
    leaveDays: Math.max(row.leaveHalfDays ?? 0, minimumLeaveHalfDays(country)) / 2,
    managerMemberId: row.managerUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const profileOf = (userId: string) => eq(staffProfiles.userId, userId);
const managedBy = (userId: string) => eq(staffProfiles.managerUserId, userId);

async function outcomesFor(scope: CompanyScope, subject: Subject): Promise<Outcome[]> {
  // A customer has no profile.
  if (subject.kind !== 'member') return [];
  const [own, managed] = await Promise.all([
    scope.count(staffProfiles, profileOf(subject.userId)),
    scope.count(staffProfiles, managedBy(subject.userId)),
  ]);
  const outcomes: Outcome[] = [
    { table: 'staff_profiles', action: 'deleted', rows: own },
    { table: 'staff_profiles', action: 'anonymised', rows: managed },
  ];
  return outcomes.filter((outcome) => outcome.rows > 0);
}

export const staffPersonalData: PersonalDataHandler = {
  module: 'staff',
  tables: [staffProfiles],
  noticeSections: ['staff.profile'],

  async exportCompany({ scope, company }, out) {
    const rows = await scope.select().from(staffProfiles).orderBy(staffProfiles.createdAt);
    const profiles = rows.map((row) => ({
      memberId: row.userId,
      ...exported(row, company.country),
    }));
    await out.json('staff/profiles.json', { profiles }, about.all);
    await out.csv(
      'staff/profiles.csv',
      [
        'member_id',
        'phone',
        'position',
        'start_date',
        'leave_days',
        'manager_member_id',
        'created_at',
        'updated_at',
      ],
      profiles.map((profile) => [
        profile.memberId,
        profile.phone,
        profile.position,
        profile.startDate,
        profile.leaveDays,
        profile.managerMemberId,
        profile.createdAt,
        profile.updatedAt,
      ]),
      about.all,
    );
  },

  async exportPerson({ scope, company }, subject, out) {
    if (subject.kind !== 'member') return;
    const [row] = await scope.select().from(staffProfiles).where(profileOf(subject.userId));
    const managerOf = await scope.count(staffProfiles, managedBy(subject.userId));
    await out.json(
      'staff/profile.json',
      { profile: row === undefined ? null : exported(row, company.country), managerOf },
      about.one,
    );
  },

  describeErasure: ({ scope }, subject) => outcomesFor(scope, subject),

  async erasePerson({ scope }, subject) {
    // Counted before anything goes, on the same transaction, so the answer is what happened.
    const done = await outcomesFor(scope, subject);
    if (subject.kind !== 'member') return done;
    await scope.update(staffProfiles).set({ managerUserId: null }).where(managedBy(subject.userId));
    await scope.delete(staffProfiles).where(profileOf(subject.userId));
    return done;
  },

  async eraseCompany({ scope }) {
    await scope.delete(staffProfiles);
  },
};
