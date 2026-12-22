// The staff module's personal data (SPEC-staff §10, SPEC-privacy §4, T34 to T36): the work details,
// the leave and the leave adjustments of the company's members.
// - A person's own export has their profile, how many people they're the manager of (who those are is
//   about them), their own leave and the days added to it. The leave they decided is about its
//   people, so it isn't there.
// - The exports hold the type, the comment and the note opened (leave-fields.ts): only an Owner with a
//   fresh code gets them.
// - Deleting a person deletes their profile, their leave and its adjustments. Where they were
//   someone's manager, the link is emptied, and that profile says "Needs a manager". Where they were
//   the last to change someone's leave, it says "A former member".
import { and, asc, eq, ne } from 'drizzle-orm';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { countLeave, type HolidaysOf } from '../../../shared/staff/day-count.ts';
import { leaveHalfDaysOf } from '../../../shared/staff/profile.ts';
import { leaveAdjustments, leaveRequests, staffProfiles } from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import { readHolidaySettings } from '../company/holiday-settings.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Described, Outcome, PersonalDataHandler, Subject } from '../privacy/types.ts';
import { leaveFields, type LeaveFields } from './leave-fields.ts';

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
  leaveAll: {
    en: 'Everyone’s leave: its type, days, status, comment and the note with a rejection. working_days leaves out weekends and public holidays. changed_by_member_id is who last decided, cancelled or changed it.',
    sv: 'Allas ledighet: typ, dagar, status, kommentar och anteckningen vid avslag. working_days räknar inte helger och helgdagar. changed_by_member_id är den som senast beslutade om, avbokade eller ändrade den.',
    de: 'Die Abwesenheiten aller Mitglieder: Art, Tage, Status, Kommentar und die Notiz zu einer Ablehnung. working_days zählt Wochenenden und Feiertage nicht mit. changed_by_member_id ist, wer sie zuletzt entschieden, storniert oder geändert hat.',
    ar: 'إجازات الجميع: النوع والأيام والحالة والتعليق والملاحظة عند الرفض. لا يشمل working_days عطل نهاية الأسبوع والعطل الرسمية. changed_by_member_id هو آخر من قرّر بشأنها أو ألغاها أو غيّرها.',
  },
  leaveOne: {
    en: 'Their leave: its type, days, status, comment and the note with a rejection, and the ID of whoever changed it last.',
    sv: 'Personens ledighet: typ, dagar, status, kommentar och anteckningen vid avslag, och ID för den som senast ändrade den.',
    de: 'Die Abwesenheiten der Person: Art, Tage, Status, Kommentar und die Notiz zu einer Ablehnung, dazu die ID der Person, die sie zuletzt geändert hat.',
    ar: 'إجازات الشخص: النوع والأيام والحالة والتعليق والملاحظة عند الرفض، ومعرّف آخر من غيّرها.',
  },
  adjustmentsAll: {
    en: 'Days an Owner added to a member’s leave for one leave year, or took off it, such as days saved from the year before. year_start is the leave year’s first day.',
    sv: 'Dagar som en ägare har lagt till eller dragit av från en medlems semester ett visst semesterår, till exempel sparade dagar. year_start är semesterårets första dag.',
    de: 'Tage, die ein Inhaber einem Mitglied für ein Urlaubsjahr gutgeschrieben oder abgezogen hat, etwa übertragene Tage. year_start ist der erste Tag des Urlaubsjahres.',
    ar: 'أيام أضافها أحد المالكين إلى إجازة عضو في سنة إجازة معيّنة أو خصمها منها، مثل الأيام المرحّلة من السنة السابقة. year_start هو أول يوم في سنة الإجازة.',
  },
  adjustmentsOne: {
    en: 'Days an Owner added to their leave for one leave year, or took off it. yearStart is the leave year’s first day.',
    sv: 'Dagar som en ägare har lagt till eller dragit av från personens semester ett visst semesterår. yearStart är semesterårets första dag.',
    de: 'Tage, die ein Inhaber der Person für ein Urlaubsjahr gutgeschrieben oder abgezogen hat. yearStart ist der erste Tag des Urlaubsjahres.',
    ar: 'أيام أضافها أحد المالكين إلى إجازة الشخص في سنة إجازة معيّنة أو خصمها منها. yearStart هو أول يوم في سنة الإجازة.',
  },
} satisfies Record<string, Described>;

type Row = typeof staffProfiles.$inferSelect;
type Leave = typeof leaveRequests.$inferSelect;

/** A profile as the exports give it, with the leave in days and the minimum filled in. */
function exported(row: Row, country: CountryCode) {
  return {
    phone: row.phone,
    position: row.position,
    startDate: row.startDate,
    leaveDays: leaveHalfDaysOf(row.leaveHalfDays, country) / 2,
    managerMemberId: row.managerUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** A leave as the exports give it, opened, with the working days it covers. */
function exportedLeave(row: Leave, fields: LeaveFields, holidaysOf: HolidaysOf) {
  return {
    type: fields.openType(row),
    status: row.status,
    firstDay: row.firstDay,
    firstPart: row.firstPart,
    lastDay: row.lastDay,
    lastPart: row.lastPart,
    workingDays: countLeave(row, holidaysOf).halfDays / 2,
    ...fields.openTexts(row),
    changedByMemberId: row.decidedBy,
    changedAt: row.decidedAt,
    createdAt: row.createdAt,
  };
}

const profileOf = (userId: string) => eq(staffProfiles.userId, userId);
const managedBy = (userId: string) => eq(staffProfiles.managerUserId, userId);
const leaveOf = (userId: string) => eq(leaveRequests.userId, userId);
const adjustmentsOf = (userId: string) => eq(leaveAdjustments.userId, userId);
/** Other people's leave they were the last to change: their own goes with them. */
const changedBy = (userId: string) =>
  and(eq(leaveRequests.decidedBy, userId), ne(leaveRequests.userId, userId));

async function outcomesFor(scope: CompanyScope, subject: Subject): Promise<Outcome[]> {
  // A customer has no profile, and takes no leave.
  if (subject.kind !== 'member') return [];
  const [own, managed, leave, changed, adjustments] = await Promise.all([
    scope.count(staffProfiles, profileOf(subject.userId)),
    scope.count(staffProfiles, managedBy(subject.userId)),
    scope.count(leaveRequests, leaveOf(subject.userId)),
    scope.count(leaveRequests, changedBy(subject.userId)),
    scope.count(leaveAdjustments, adjustmentsOf(subject.userId)),
  ]);
  const outcomes: Outcome[] = [
    { table: 'staff_profiles', action: 'deleted', rows: own },
    { table: 'staff_profiles', action: 'anonymised', rows: managed },
    { table: 'leave_requests', action: 'deleted', rows: leave },
    { table: 'leave_requests', action: 'anonymised', rows: changed },
    { table: 'leave_adjustments', action: 'deleted', rows: adjustments },
  ];
  return outcomes.filter((outcome) => outcome.rows > 0);
}

/** The adjustments as the exports give them, in days: each person's oldest leave year first. */
async function readAdjustments(scope: CompanyScope, userId?: string) {
  const rows = await scope
    .select()
    .from(leaveAdjustments)
    .where(userId === undefined ? undefined : adjustmentsOf(userId))
    .orderBy(asc(leaveAdjustments.userId), asc(leaveAdjustments.yearStart));
  return rows.map((row) => ({
    memberId: row.userId,
    yearStart: row.yearStart,
    days: row.halfDays / 2,
    updatedAt: row.updatedAt,
  }));
}

export function staffPersonalData(cipher: FieldCipher): PersonalDataHandler {
  const fields = leaveFields(cipher);
  /** Leave as the exports give it, first to start first. */
  async function readLeave(scope: CompanyScope, country: CountryCode, userId?: string) {
    const holidaysOf = { country, ...(await readHolidaySettings(scope)) };
    const rows = await scope
      .select()
      .from(leaveRequests)
      .where(userId === undefined ? undefined : leaveOf(userId))
      .orderBy(asc(leaveRequests.firstDay), asc(leaveRequests.createdAt), asc(leaveRequests.id));
    return rows.map((row) => ({
      memberId: row.userId,
      ...exportedLeave(row, fields, holidaysOf),
    }));
  }

  return {
    module: 'staff',
    tables: [staffProfiles, leaveRequests, leaveAdjustments],
    noticeSections: ['staff.profile', 'staff.leave'],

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
      const leave = await readLeave(scope, company.country);
      await out.json('staff/leave.json', { leave }, about.leaveAll);
      await out.csv(
        'staff/leave.csv',
        [
          'member_id',
          'type',
          'status',
          'first_day',
          'first_part',
          'last_day',
          'last_part',
          'working_days',
          'comment',
          'decision_note',
          'changed_by_member_id',
          'changed_at',
          'created_at',
        ],
        leave.map((one) => [
          one.memberId,
          one.type,
          one.status,
          one.firstDay,
          one.firstPart,
          one.lastDay,
          one.lastPart,
          one.workingDays,
          one.comment,
          one.decisionNote,
          one.changedByMemberId,
          one.changedAt,
          one.createdAt,
        ]),
        about.leaveAll,
      );
      const adjustments = await readAdjustments(scope);
      await out.json('staff/leave-adjustments.json', { adjustments }, about.adjustmentsAll);
      await out.csv(
        'staff/leave-adjustments.csv',
        ['member_id', 'year_start', 'days', 'updated_at'],
        adjustments.map((one) => [one.memberId, one.yearStart, one.days, one.updatedAt]),
        about.adjustmentsAll,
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
      const leave = await readLeave(scope, company.country, subject.userId);
      await out.json('staff/leave.json', { leave }, about.leaveOne);
      const adjustments = await readAdjustments(scope, subject.userId);
      await out.json('staff/leave-adjustments.json', { adjustments }, about.adjustmentsOne);
    },

    describeErasure: ({ scope }, subject) => outcomesFor(scope, subject),

    async erasePerson({ scope }, subject) {
      // Counted before anything goes, on the same transaction, so the answer is what happened.
      const done = await outcomesFor(scope, subject);
      if (subject.kind !== 'member') return done;
      await scope
        .update(staffProfiles)
        .set({ managerUserId: null })
        .where(managedBy(subject.userId));
      await scope.delete(staffProfiles).where(profileOf(subject.userId));
      await scope.update(leaveRequests).set({ decidedBy: null }).where(changedBy(subject.userId));
      await scope.delete(leaveRequests).where(leaveOf(subject.userId));
      await scope.delete(leaveAdjustments).where(adjustmentsOf(subject.userId));
      return done;
    },

    async eraseCompany({ scope }) {
      await scope.delete(leaveAdjustments);
      await scope.delete(leaveRequests);
      await scope.delete(staffProfiles);
    },
  };
}
