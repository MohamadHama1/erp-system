// The demo appointments are made up, fit the form's own checks, name only people and customers of
// their own demo company, and have one double-booking and one absence each to show (SPEC-calendar §15),
// and one customer with something behind them and something to come (SPEC-insights §6).
import { describe, expect, it } from 'vitest';
import { appointmentBody, mayChange } from '../../../shared/calendar/appointment.ts';
import { halfDaysOf, overlapping } from '../../../shared/calendar/period.ts';
import { overlaps } from '../../../shared/staff/day-count.ts';
import { addDays } from '../../../shared/days.ts';
import { demoCustomers } from '../customers/seed.ts';
import { demoCompanies } from '../identity/seed.ts';
import { demoLeave, demoSpan } from '../staff/seed.ts';
import { demoAppointments } from './seed.ts';

const monday = '2027-01-11';
const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri'];
const periodOf = (one: { week: number; day: string; from: string; to: string }) => {
  const date = addDays(monday, one.week * 7 + weekdays.indexOf(one.day));
  return { from: `${date}T${one.from}`, to: `${date}T${one.to}` };
};

describe('the demo appointments', () => {
  it('are in both demo companies', () => {
    expect(Object.keys(demoAppointments)).toEqual(demoCompanies.map((company) => company.slug));
  });

  describe.each(demoCompanies.map((company) => [company.slug, company] as const))(
    '%s',
    (slug, { people }) => {
      const all = demoAppointments[slug] ?? [];

      it('are valid, for its own customers and people, and made by someone who may', () => {
        const customers = (demoCustomers[slug] ?? []).map(({ name }) => name);
        for (const { title, customer, place = null, notes = null, ...one } of all) {
          const period = periodOf(one);
          const id = '0a0c4a52-3f3e-4c39-9d0a-3d5a3f1f0a01';
          const input = { title, ...period, personIds: [id], customerId: null, place, notes };
          expect(appointmentBody.parse(input)).toEqual({ ...input, despiteConflicts: false });
          expect([title, period.from < period.to]).toEqual([title, true]);
          if (customer !== undefined) expect(customers).toContain(customer);
          expect(new Set(one.people).size).toBe(one.people.length);
          for (const email of one.people) expect(people.map((p) => p.email)).toContain(email);
          const role = people.find(({ email }) => email === one.createdBy)?.role ?? 'employee';
          expect([title, mayChange({ userId: one.createdBy, role }, one.people)]).toEqual([
            title,
            true,
          ]);
        }
      });

      it('give one customer something behind them and something to come, on any day of the week', () => {
        const customersIn = (isThen: (week: number) => boolean) =>
          new Set(all.flatMap((one) => (isThen(one.week) ? (one.customer ?? []) : [])));
        const before = customersIn((week) => week < 0);
        const after = customersIn((week) => week > 0);
        expect([...before].filter((customer) => after.has(customer))).toHaveLength(1);
      });

      it('double-book one person once, and one while they’re on leave', () => {
        const clashes = all.flatMap((one, index) =>
          all
            .slice(index + 1)
            .filter((other) => overlapping(periodOf(one), periodOf(other)))
            .flatMap((other) => one.people.filter((email) => other.people.includes(email))),
        );
        expect(clashes).toHaveLength(1);
        const away = all.flatMap((one) =>
          (demoLeave[slug] ?? []).filter(
            (leave) =>
              leave.status === 'approved' &&
              one.people.includes(leave.who) &&
              overlaps(demoSpan(leave, monday), halfDaysOf(periodOf(one))),
          ),
        );
        expect(away).toHaveLength(1);
      });
    },
  );
});
