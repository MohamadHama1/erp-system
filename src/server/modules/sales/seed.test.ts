// The demo quotes and invoices, and the details they print, are made up, fit the forms' own checks, and
// name only people, customers and quotes of their own demo company (T42, T43). What the seed writes with
// them is tested in personal-data.db.test.ts.
import { describe, expect, it } from 'vitest';
import { detailsBody } from '../../../shared/company/profile.ts';
import { addDays } from '../../../shared/days.ts';
import { openByAge } from '../../../shared/insights/reports.ts';
import { invoiceBody } from '../../../shared/sales/invoice.ts';
import { quoteBody } from '../../../shared/sales/quote.ts';
import { demoDetails } from '../company/seed.ts';
import { demoCustomers } from '../customers/seed.ts';
import { demoCompanies } from '../identity/seed.ts';
import { demoInvoices } from './seed-invoices.ts';
import { demoQuotes } from './seed.ts';

it('both demo companies have details that a save would take as they are', () => {
  expect(Object.keys(demoDetails)).toEqual(demoCompanies.map((company) => company.slug));
  for (const { slug, name, country } of demoCompanies) {
    const { country: theirs, ...details } = demoDetails[slug as keyof typeof demoDetails];
    expect([theirs, details.name]).toEqual([country, name]);
    expect(detailsBody[country].parse(details)).toEqual(details);
    expect(details.privacyContact).toMatch(/\.example$/);
  }
});

describe('the demo quotes', () => {
  it.each(demoCompanies.map((company) => [company.slug, company] as const))(
    '%s: each is valid, for its own customers and from its Owners and Managers',
    (slug, { people }) => {
      const customers = (demoCustomers[slug] ?? []).filter(({ archived }) => archived !== true);
      const demo = demoQuotes[slug] ?? [];
      expect(demo.length).toBeGreaterThan(0);
      for (const { customer, by, daysAgo, validDays, outcome, ...details } of demo) {
        const input = { ...details, customerId: null, validUntil: null };
        expect(quoteBody.parse(input)).toEqual(input);
        if (customer !== null) expect(customers.map(({ name }) => name)).toContain(customer);
        expect(['owner', 'manager']).toContain(people.find(({ email }) => email === by)?.role);
        if (outcome === 'draft') continue;
        expect(customer).not.toBeNull();
        expect(validDays).not.toBeNull();
        // An answer comes before today, and while the quote still held.
        if (outcome !== 'sent') {
          expect(outcome.after).toBeLessThan(Math.min(daysAgo, validDays ?? 0));
        }
      }
      const ages = demo.map(({ daysAgo }) => daysAgo);
      expect(ages).toEqual([...ages].sort((a, b) => b - a));
    },
  );
});

describe('the demo invoices', () => {
  it.each(demoCompanies.map((company) => [company.slug, company] as const))(
    '%s: each is valid, for its own customers and quotes, and from its Owners and Managers',
    (slug, { people }) => {
      const customers = (demoCustomers[slug] ?? []).filter(({ archived }) => archived !== true);
      const accepted = (demoQuotes[slug] ?? []).filter(
        ({ outcome }) => typeof outcome === 'object' && outcome.answer === 'accepted',
      );
      const demo = demoInvoices[slug] ?? [];
      expect(demo.length).toBeGreaterThan(0);
      for (const [index, one] of demo.entries()) {
        const role = people.find(({ email }) => email === one.by)?.role;
        if ('cancels' in one) {
          expect(role).toBe('owner');
          // It cancels one that was issued before it.
          const wrong = demo
            .slice(0, index)
            .find((other) => 'reference' in other && other.reference === one.cancels);
          expect(wrong).toBeDefined();
          if (wrong !== undefined && 'outcome' in wrong) expect(wrong.outcome).not.toBe('draft');
          continue;
        }
        const { by, daysAgo, supplied, outcome, ...rest } = one;
        expect(by).toBe(one.by);
        expect(['owner', 'manager']).toContain(role);
        if (outcome !== 'draft') expect(supplied).not.toBeNull();
        // Paid by today.
        if (typeof outcome === 'object') expect(outcome.paidAfter).toBeLessThanOrEqual(daysAgo);
        // From the first day of supply to the last, and not after it was issued.
        if (supplied !== null) expect(supplied[0]).toBeGreaterThanOrEqual(supplied[1]);
        if (supplied !== null) expect(supplied[1]).toBeGreaterThanOrEqual(0);
        if ('quote' in rest) {
          const quote = accepted.find(({ reference }) => reference === rest.quote);
          expect(quote).toBeDefined();
          const { outcome: answer, daysAgo: sent } = quote ?? {};
          // It was accepted before the invoice was written.
          if (typeof answer === 'object')
            expect((sent ?? 0) - answer.after).toBeGreaterThan(daysAgo);
          continue;
        }
        const { customer, ...details } = rest;
        expect(customers.map(({ name }) => name)).toContain(customer);
        const dates = { supplyFrom: null, supplyTo: null, paymentTermsDays: 30 };
        const input = { ...details, ...dates, customerId: null };
        expect(invoiceBody.parse(input)).toEqual(input);
      }
      const ages = demo.map(({ daysAgo }) => daysAgo);
      expect(ages).toEqual([...ages].sort((a, b) => b - a));
    },
  );

  // So the reports have a spread to show (T54). Their terms are 30 days in Sweden and 14 in Germany.
  it.each(demoCompanies.map(({ slug, country }) => [slug, country === 'SE' ? 30 : 14] as const))(
    '%s: some are still open, not due yet, a little late and more than 30 days late',
    (slug, terms) => {
      const demo = demoInvoices[slug] ?? [];
      const cancelled = demo.flatMap((one) => ('cancels' in one ? [one.cancels] : []));
      const today = '2027-01-13';
      const open = demo.flatMap((one) => {
        if (!('outcome' in one) || one.outcome !== 'issued') return [];
        if ('reference' in one && cancelled.includes(one.reference ?? '')) return [];
        return [{ dueOn: addDays(today, terms - one.daysAgo), count: 1, amount: 1 }];
      });
      const { groups } = openByAge(open, today);
      const some = groups.filter(({ count }) => count > 0).map(({ group }) => group);
      expect(some).toEqual(['notDue', 'upTo30', 'upTo60']);
    },
  );
});
