// The calendar's part in exports and deletions (SPEC-calendar §9, SPEC-privacy §4 to §7, T47).
// - A customer's export has the appointments with them, and nothing about the staff. A person's has
//   the ones they're on, made or changed last, without the notes: those can be about someone else.
// - Deleting a customer deletes the appointments with them: the place is often their home, and the
//   notes are about them, so one without the link would still say who it was.
// - Deleting a person takes them off their appointments, and deletes the ones that were only theirs.
//   What they made or changed says "A former member".
import { and, asc, count, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { appointmentPeople, appointments } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Described, Outcome, PersonalDataHandler, Subject } from '../privacy/types.ts';

const about = {
  all: {
    en: 'Every appointment: title, start and end (in UTC), the customer it’s with, place, notes, and who made it and changed it last, and when. People are named by the member_id in identity/members.csv.',
    sv: 'Alla bokningar: titel, start och slut (i UTC), vilken kund det gäller, plats, anteckningar, och vem som skapade och senast ändrade den, och när. Personer anges med member_id från identity/members.csv.',
    de: 'Alle Termine: Titel, Beginn und Ende (in UTC), mit welchem Kunden, Ort, Notizen, und wer ihn wann angelegt und zuletzt geändert hat. Personen sind mit der member_id aus identity/members.csv angegeben.',
    ar: 'كل المواعيد: العنوان ووقت البداية والنهاية (بالتوقيت العالمي UTC) والعميل والمكان والملاحظات، ومن أنشأ الموعد ومن عدّله آخر مرة ومتى. يُشار إلى الأشخاص بالمعرّف member_id الموجود في identity/members.csv.',
  },
  people: {
    en: 'Who is on which appointment, one row for each person on each appointment.',
    sv: 'Vem som är med på vilken bokning, en rad per person och bokning.',
    de: 'Wer bei welchem Termin dabei ist, eine Zeile pro Person und Termin.',
    ar: 'من يشارك في أي موعد، صف لكل شخص في كل موعد.',
  },
  customer: {
    en: 'The appointments with the customer: title, start and end (in UTC), place, notes, and when each was added and last changed.',
    sv: 'Bokningarna med kunden: titel, start och slut (i UTC), plats, anteckningar, och när var och en lades till och senast ändrades.',
    de: 'Die Termine mit dem Kunden: Titel, Beginn und Ende (in UTC), Ort, Notizen, und wann jeder angelegt und zuletzt geändert wurde.',
    ar: 'المواعيد مع العميل: العنوان ووقت البداية والنهاية (بالتوقيت العالمي UTC) والمكان والملاحظات، ومتى أُضيف كل موعد وآخر تعديل له.',
  },
  person: {
    en: 'The appointments they’re on (on), made (created) or changed last (changed): title, start and end (in UTC), place, and when each was added and last changed. The notes aren’t here: they can be about someone else.',
    sv: 'Bokningarna personen är med på (on), har skapat (created) eller senast har ändrat (changed): titel, start och slut (i UTC), plats, och när var och en lades till och senast ändrades. Anteckningarna finns inte här: de kan handla om någon annan.',
    de: 'Die Termine, bei denen die Person dabei ist (on), die sie angelegt hat (created) oder zuletzt geändert hat (changed): Titel, Beginn und Ende (in UTC), Ort, und wann jeder angelegt und zuletzt geändert wurde. Die Notizen stehen nicht hier: Sie können andere betreffen.',
    ar: 'المواعيد التي يشارك فيها الشخص (on) أو أنشأها (created) أو عدّلها آخر مرة (changed): العنوان ووقت البداية والنهاية (بالتوقيت العالمي UTC) والمكان، ومتى أُضيف كل موعد وآخر تعديل له. الملاحظات غير موجودة هنا لأنها قد تخص شخصًا آخر.',
  },
} satisfies Record<string, Described>;

const withCustomer = (customerId: string) => eq(appointments.customerId, customerId);
const isOn = (userId: string) => eq(appointmentPeople.userId, userId);
const madeBy = (userId: string) => eq(appointments.createdBy, userId);
const changedBy = (userId: string) => eq(appointments.updatedBy, userId);

const inOrder = [asc(appointments.startsAt), asc(appointments.id)] as const;

/** The appointments nobody but this person is on. */
async function onlyTheirs(scope: CompanyScope, userId: string): Promise<string[]> {
  const rows = await scope
    .select({ id: appointmentPeople.appointmentId })
    .from(appointmentPeople)
    .groupBy(appointmentPeople.appointmentId)
    .having(and(eq(count(), 1), eq(sql`max(${appointmentPeople.userId})`, userId)));
  return rows.map(({ id }) => id);
}

/** What a deletion does, and which appointments go with it. */
async function planFor(
  scope: CompanyScope,
  subject: Subject,
): Promise<{ outcomes: Outcome[]; appointmentIds: string[] }> {
  let appointmentIds: string[];
  const outcomes: Outcome[] = [];
  if (subject.kind === 'customer') {
    const rows = await scope
      .select({ id: appointments.id })
      .from(appointments)
      .where(withCustomer(subject.customerId));
    appointmentIds = rows.map(({ id }) => id);
    outcomes.push({ table: 'appointments', action: 'deleted', rows: appointmentIds.length });
  } else {
    const { userId } = subject;
    appointmentIds = await onlyTheirs(scope, userId);
    const going = new Set(appointmentIds);
    const [on, named] = await Promise.all([
      scope.count(appointmentPeople, isOn(userId)),
      scope
        .select({ id: appointments.id })
        .from(appointments)
        .where(or(madeBy(userId), changedBy(userId))),
    ]);
    outcomes.push(
      { table: 'appointments', action: 'deleted', rows: appointmentIds.length },
      { table: 'appointment_people', action: 'deleted', rows: on },
      {
        table: 'appointments',
        action: 'anonymised',
        rows: named.filter(({ id }) => !going.has(id)).length,
      },
    );
  }
  return { outcomes: outcomes.filter(({ rows }) => rows > 0), appointmentIds };
}

export const calendarPersonalData: PersonalDataHandler = {
  module: 'calendar',
  tables: [appointments, appointmentPeople],
  noticeSections: ['calendar.appointments'],

  async exportCompany({ scope }, out) {
    const rows = await scope
      .select()
      .from(appointments)
      .orderBy(...inOrder);
    const people = await scope
      .select({
        appointmentId: appointmentPeople.appointmentId,
        memberId: appointmentPeople.userId,
      })
      .from(appointmentPeople)
      .orderBy(asc(appointmentPeople.appointmentId), asc(appointmentPeople.userId));
    const on = new Map<string, string[]>(rows.map(({ id }) => [id, []]));
    for (const { appointmentId, memberId } of people) on.get(appointmentId)?.push(memberId);
    await out.json(
      'calendar/appointments.json',
      {
        appointments: rows.map((row) => ({
          id: row.id,
          title: row.title,
          startsAt: row.startsAt,
          endsAt: row.endsAt,
          memberIds: on.get(row.id),
          customerId: row.customerId,
          place: row.place,
          notes: row.notes,
          createdByMemberId: row.createdBy,
          updatedByMemberId: row.updatedBy,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        })),
      },
      about.all,
    );
    await out.csv(
      'calendar/appointments.csv',
      [
        'id',
        'title',
        'starts_at',
        'ends_at',
        'customer_id',
        'place',
        'notes',
        'created_by_member_id',
        'updated_by_member_id',
        'created_at',
        'updated_at',
      ],
      rows.map((row) => [
        row.id,
        row.title,
        row.startsAt,
        row.endsAt,
        row.customerId,
        row.place,
        row.notes,
        row.createdBy,
        row.updatedBy,
        row.createdAt,
        row.updatedAt,
      ]),
      about.all,
    );
    await out.csv(
      'calendar/appointment-people.csv',
      ['appointment_id', 'member_id'],
      people.map((person) => [person.appointmentId, person.memberId]),
      about.people,
    );
  },

  async exportPerson({ scope }, subject, out) {
    // The columns by name in both, so nothing about anyone else can slip in.
    const columns = {
      title: appointments.title,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      place: appointments.place,
      createdAt: appointments.createdAt,
      updatedAt: appointments.updatedAt,
    };
    if (subject.kind === 'customer') {
      const withThem = await scope
        .select({ ...columns, notes: appointments.notes })
        .from(appointments)
        .where(withCustomer(subject.customerId))
        .orderBy(...inOrder);
      await out.json('calendar/appointments.json', { appointments: withThem }, about.customer);
      return;
    }
    const { userId } = subject;
    const theirs = await scope
      .select({
        ...columns,
        personId: appointmentPeople.id,
        createdBy: appointments.createdBy,
        updatedBy: appointments.updatedBy,
      })
      .from(appointments)
      .leftJoin(
        appointmentPeople,
        and(eq(appointmentPeople.appointmentId, appointments.id), isOn(userId)),
      )
      .where(or(isNotNull(appointmentPeople.id), madeBy(userId), changedBy(userId)))
      .orderBy(...inOrder);
    await out.json(
      'calendar/appointments.json',
      {
        appointments: theirs.map(({ personId, createdBy, updatedBy, ...appointment }) => ({
          ...appointment,
          on: personId !== null,
          created: createdBy === userId,
          changed: updatedBy === userId,
        })),
      },
      about.person,
    );
  },

  describeErasure: async ({ scope }, subject) => (await planFor(scope, subject)).outcomes,

  async erasePerson({ scope }, subject) {
    // Counted before anything goes, on the same transaction, so the answer is what happened.
    const { outcomes, appointmentIds } = await planFor(scope, subject);
    if (appointmentIds.length > 0) {
      await scope
        .delete(appointmentPeople)
        .where(inArray(appointmentPeople.appointmentId, appointmentIds));
      await scope.delete(appointments).where(inArray(appointments.id, appointmentIds));
    }
    if (subject.kind === 'member') {
      const { userId } = subject;
      await scope.delete(appointmentPeople).where(isOn(userId));
      await scope.update(appointments).set({ createdBy: null }).where(madeBy(userId));
      await scope.update(appointments).set({ updatedBy: null }).where(changedBy(userId));
    }
    return outcomes;
  },

  async eraseCompany({ scope }) {
    await scope.delete(appointmentPeople);
    await scope.delete(appointments);
  },
};
