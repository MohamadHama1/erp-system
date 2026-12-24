// The demo quotes and the details they print are made up, fit the forms' own checks, and name only
// people and customers of their own demo company (T42). What the seed writes with them is tested in
// personal-data.db.test.ts.
import { describe, expect, it } from 'vitest';
import { detailsBody } from '../../../shared/company/profile.ts';
import { quoteBody } from '../../../shared/sales/quote.ts';
import { demoDetails } from '../company/seed.ts';
import { demoCustomers } from '../customers/seed.ts';
import { demoCompanies } from '../identity/seed.ts';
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
