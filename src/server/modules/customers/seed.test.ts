// The demo customers are made up and can't reach anyone, and each passes the form's own checks.
import { describe, expect, it } from 'vitest';
import { customerBody } from '../../../shared/customers/customer.ts';
import { demoCompanies } from '../identity/seed.ts';
import { noteBody } from '../../../shared/customers/note.ts';
import { demoCustomers, demoNotes } from './seed.ts';

/**
 * Numbers kept free for fiction: PTS's Swedish ones (Stockholm, Malmö, Gothenburg, mobile), and
 * the Bundesnetzagentur's German ones (Berlin, Cologne, Munich, Hamburg, mobile).
 */
const fictionalNumbers = [
  /^08465004\d\d$/,
  /^04062804\d\d$/,
  /^03139006\d\d$/,
  /^07017406(0[5-9]|[1-9]\d)$/,
  /^03023125\d{3}$/,
  /^02214710\d{3}$/,
  /^08999998\d{3}$/,
  /^04066969\d{3}$/,
  /^017139200\d\d$/,
];

describe('the demo customers', () => {
  it('are in both demo companies, with an archived one each', () => {
    expect(Object.keys(demoCustomers)).toEqual(demoCompanies.map((company) => company.slug));
    for (const customers of Object.values(demoCustomers)) {
      expect(customers.filter((customer) => customer.archived)).toHaveLength(1);
    }
  });

  it.each(
    Object.values(demoCustomers)
      .flat()
      .map((customer) => [customer.name, customer] as const),
  )('%s is valid, and nobody can be reached through them', (_name, { archived, ...customer }) => {
    void archived;
    expect(customerBody.parse(customer)).toMatchObject({
      name: customer.name,
      vatId: customer.vatId,
    });
    if (customer.email !== null) expect(customer.email).toMatch(/\.example$/);
    if (customer.phone !== null) {
      const digits = customer.phone.replace(/\D/g, '');
      expect(
        fictionalNumbers.some((range) => range.test(digits)),
        customer.phone,
      ).toBe(true);
    }
    if (customer.street !== null) {
      expect(customer.street).toMatch(/^(Exempel|Eksempel|Muster|Beispiel)/);
    }
  });
});

describe('the demo notes', () => {
  it('are on customers of the same company, an archived one too, and one was changed', () => {
    expect(Object.keys(demoNotes)).toEqual(Object.keys(demoCustomers));
    for (const [workspace, notes] of Object.entries(demoNotes)) {
      const customers = demoCustomers[workspace] ?? [];
      const noted = notes.map((note) => customers.find(({ name }) => name === note.customer));
      expect(noted).not.toContain(undefined);
      expect(noted.some((customer) => customer?.archived)).toBe(true);
      expect(notes.some((note) => note.edited)).toBe(true);
      for (const { body } of notes) expect(noteBody.parse({ body }).body).toBe(body);
      // Written after the customer was added, a day apart from the next, and before now.
      for (const [index, customer] of customers.entries()) {
        const age = (customers.length - index) * 24;
        for (const note of notes.filter(({ customer: name }) => name === customer.name)) {
          expect(note.after).toBeGreaterThan(0);
          expect(note.after + 1).toBeLessThan(age);
        }
      }
    }
  });
});
