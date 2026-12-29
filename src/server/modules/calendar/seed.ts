// Demo appointments for `pnpm db:seed` and the tenancy tests (SPEC-calendar §15, T47), in both demo
// companies: this week, the next ones and one some weeks ago, for some of their demo customers. In
// each, one customer has both a past one and one to come, for their history (SPEC-insights §6). Two are
// at the same time for one person, and one is while its person is on leave (staff/seed.ts). All of it
// is made up (app.md §2).
import { randomUUID } from 'node:crypto';
import { appointmentBody } from '../../../shared/calendar/appointment.ts';
import { mondayOf } from '../../../shared/calendar/week.ts';
import { addDays } from '../../../shared/days.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import { momentAt } from '../../../shared/time-zone.ts';
import { appointmentPeople, appointments, customers, memberships } from '../../db/schema/index.ts';
import { todayAt } from '../company/today.ts';
import type { Contact } from '../identity/members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { demoCompanies } from '../identity/seed.ts';

const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri'] as const;

interface DemoAppointment {
  readonly title: string;
  /** Which week it's in, counted from this one, and its day. */
  readonly week: number;
  readonly day: (typeof weekdays)[number];
  /** On the clock at the company. */
  readonly from: string;
  readonly to: string;
  /** By email. */
  readonly people: readonly string[];
  /** By name, one of the company's demo customers. */
  readonly customer?: string;
  readonly place?: string;
  readonly notes?: string;
  readonly createdBy: string;
}

const astrid = 'astrid.lindqvist@nordvik-lund.example';
const johan = 'johan.ek@nordvik-lund.example';
const layla = 'layla.haddad@nordvik-lund.example';
const elin = 'elin.sandberg@sandberg-redovisning.example';
const katrin = 'katrin.bergmann@bergmann-haustechnik.example';
const lukas = 'lukas.weber@bergmann-haustechnik.example';
const mehmet = 'mehmet.yilmaz@bergmann-haustechnik.example';
const sabine = 'sabine.krueger@krueger-steuerberatung.example';

/** By workspace address (`demoCompanies`). */
export const demoAppointments: Readonly<Record<string, readonly DemoAppointment[]>> = {
  'nordvik-lund': [
    {
      // Before their invoice (sales/seed-invoices.ts).
      title: 'Leverans av barpallar',
      week: -7,
      day: 'thu',
      from: '08:00',
      to: '09:00',
      people: [johan, layla],
      customer: 'Kafé Måsen i Malmö',
      place: 'Kafé Måsen, baren',
      createdBy: johan,
    },
    {
      title: 'Veckomöte',
      week: 0,
      day: 'mon',
      from: '08:30',
      to: '09:15',
      people: [astrid, johan, layla, elin],
      place: 'Köket',
      createdBy: astrid,
    },
    {
      title: 'Mäta upp uteserveringen',
      week: 0,
      day: 'tue',
      from: '13:00',
      to: '15:00',
      people: [johan, layla],
      customer: 'Kafé Måsen i Malmö',
      place: 'Kafé Måsen, uteserveringen',
      notes: 'Ta med lasermätaren.\nParkera på baksidan.',
      createdBy: johan,
    },
    {
      title: 'Leverans av ek',
      week: 0,
      day: 'wed',
      from: '10:00',
      to: '11:00',
      people: [layla],
      place: 'Lastkajen',
      createdBy: johan,
    },
    {
      title: 'Fotografering av bänkarna',
      week: 0,
      day: 'wed',
      from: '10:30',
      to: '12:00',
      people: [astrid, layla],
      place: 'Verkstaden',
      createdBy: astrid,
    },
    {
      title: 'Månadsavstämning',
      week: 0,
      day: 'thu',
      from: '14:00',
      to: '15:30',
      people: [astrid, elin],
      createdBy: astrid,
    },
    {
      title: 'Sortera beslag',
      week: 0,
      day: 'fri',
      from: '09:00',
      to: '11:00',
      people: [layla],
      createdBy: layla,
    },
    {
      title: 'Genomgång med styrelsen',
      week: 1,
      day: 'tue',
      from: '18:00',
      to: '19:30',
      people: [johan],
      customer: 'Bostadsrättsföreningen Lyktan 7',
      place: 'Föreningslokalen',
      createdBy: johan,
    },
    {
      title: 'Montering av uteserveringen',
      week: 2,
      day: 'wed',
      from: '08:00',
      to: '15:30',
      people: [johan],
      customer: 'Kafé Måsen i Malmö',
      place: 'Kafé Måsen, uteserveringen',
      createdBy: johan,
    },
    {
      title: 'Bokslut, första genomgången',
      week: 5,
      day: 'thu',
      from: '09:00',
      to: '12:00',
      people: [elin],
      createdBy: astrid,
    },
  ],
  'bergmann-haustechnik': [
    {
      // After the emergency call (sales/seed-invoices.ts).
      title: 'Nachkontrolle Haus 3',
      week: -4,
      day: 'thu',
      from: '10:00',
      to: '11:00',
      people: [lukas],
      customer: 'Hausverwaltung Schönblick GmbH',
      createdBy: lukas,
    },
    {
      title: 'Wochenbesprechung',
      week: 0,
      day: 'mon',
      from: '07:30',
      to: '08:00',
      people: [katrin, lukas, mehmet],
      place: 'Büro',
      createdBy: katrin,
    },
    {
      title: 'Wartung der Heizung',
      week: 0,
      day: 'tue',
      from: '06:00',
      to: '09:00',
      people: [mehmet],
      customer: 'Bäckerei Körnle',
      place: 'Backstube, Eingang über den Hof',
      notes: 'Vor dem Verkaufsstart fertig sein.',
      createdBy: lukas,
    },
    {
      title: 'Aufmaß für vier Häuser',
      week: 0,
      day: 'wed',
      from: '09:00',
      to: '13:00',
      people: [lukas, mehmet],
      customer: 'Hausverwaltung Schönblick GmbH',
      createdBy: lukas,
    },
    {
      title: 'Übergabe der Klimaanlage',
      week: 0,
      day: 'wed',
      from: '12:00',
      to: '13:30',
      people: [lukas],
      customer: 'Gasthof Zum Steinbock',
      place: 'Gastraum',
      createdBy: katrin,
    },
    {
      title: 'Unterlagen für die Steuer',
      week: 0,
      day: 'thu',
      from: '10:00',
      to: '11:00',
      people: [katrin, sabine],
      createdBy: katrin,
    },
    {
      title: 'Werkzeug prüfen',
      week: 0,
      day: 'fri',
      from: '13:00',
      to: '14:30',
      people: [mehmet],
      createdBy: mehmet,
    },
    {
      title: 'Angebote besprechen',
      week: 1,
      day: 'tue',
      from: '15:00',
      to: '16:00',
      people: [katrin, lukas],
      createdBy: katrin,
    },
    {
      title: 'Abnahme beim Kunden',
      week: 6,
      day: 'wed',
      from: '09:00',
      to: '11:00',
      people: [lukas],
      customer: 'Hausverwaltung Schönblick GmbH',
      createdBy: katrin,
    },
  ],
};

/**
 * Gives a demo company its appointments. Safe to run again: a company that has any is left as it is.
 * Someone who isn't there any more is left out, and an appointment without anyone isn't made. Returns
 * how many were created.
 */
export async function seedDemoAppointments(
  scope: CompanyScope,
  /** The members' names and emails, from identity. */
  contacts: (userIds: readonly string[]) => Promise<Map<string, Contact>>,
  workspace: string,
  now = new Date(),
): Promise<number> {
  const country = demoCompanies.find((company) => company.slug === workspace)?.country;
  if (country === undefined || (await scope.count(appointments)) > 0) return 0;
  const { timeZone } = getJurisdiction(country);
  const members = await scope
    .select({ id: memberships.id, userId: memberships.userId })
    .from(memberships);
  const people = await contacts(members.map(({ userId }) => userId));
  const memberOf = new Map(members.map((one) => [people.get(one.userId)?.email, one]));
  const customerIds = new Map(
    (await scope.select({ id: customers.id, name: customers.name }).from(customers)).map(
      (customer) => [customer.name, customer.id],
    ),
  );
  const monday = mondayOf(todayAt(country, now));

  let created = 0;
  for (const { week, day, customer, createdBy, people: emails, ...rest } of demoAppointments[
    workspace
  ] ?? []) {
    const on = emails.flatMap((email) => memberOf.get(email) ?? []);
    if (on.length === 0) continue;
    const date = addDays(monday, week * 7 + weekdays.indexOf(day));
    // Checked as a save would be.
    const { title, from, to, customerId, place, notes } = appointmentBody.parse({
      title: rest.title,
      from: `${date}T${rest.from}`,
      to: `${date}T${rest.to}`,
      personIds: on.map(({ id }) => id),
      customerId: customerIds.get(customer ?? '') ?? null,
      place: rest.place ?? null,
      notes: rest.notes ?? null,
    });
    const [startsAt, endsAt] = [momentAt(timeZone, from), momentAt(timeZone, to)];
    if (startsAt === undefined || endsAt === undefined) throw new Error(`no such time: ${from}`);
    const id = randomUUID();
    const maker = memberOf.get(createdBy)?.userId ?? null;
    await scope.insert(appointments).values({
      id,
      title,
      startsAt,
      endsAt,
      customerId,
      place,
      notes,
      createdBy: maker,
      updatedBy: maker,
      createdAt: now,
      updatedAt: now,
    });
    await scope
      .insert(appointmentPeople)
      .values(on.map(({ userId }) => ({ id: randomUUID(), appointmentId: id, userId })));
    created += 1;
  }
  return created;
}
