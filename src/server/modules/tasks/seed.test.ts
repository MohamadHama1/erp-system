// The demo projects are made up, fit the form's own checks, and name only people and customers of
// their own demo company.
import { describe, expect, it } from 'vitest';
import { projectBody, projectStatuses } from '../../../shared/tasks/project.ts';
import { demoCustomers } from '../customers/seed.ts';
import { demoCompanies } from '../identity/seed.ts';
import { demoProjects } from './seed.ts';

describe('the demo projects', () => {
  it('are in both demo companies, in every status', () => {
    expect(Object.keys(demoProjects)).toEqual(demoCompanies.map((company) => company.slug));
    for (const projects of Object.values(demoProjects)) {
      expect(new Set(projects.map((project) => project.status))).toEqual(new Set(projectStatuses));
    }
  });

  it.each(demoCompanies.map((company) => [company.slug, company] as const))(
    '%s: each is valid, for its own customers and people',
    (slug, { people }) => {
      const customers = (demoCustomers[slug] ?? []).map((customer) => customer.name);
      const emails = people.map((person) => person.email);
      for (const { name, description, customer, members, createdBy } of demoProjects[slug] ?? []) {
        const input = { name, description, customerId: null, memberIds: [] };
        expect(projectBody.parse(input)).toEqual(input);
        if (customer !== undefined) expect(customers).toContain(customer);
        for (const email of [...members, createdBy]) expect(emails).toContain(email);
        expect(new Set(members).size).toBe(members.length);
        // Only Owners and Managers create projects (§3).
        expect(people.find(({ email }) => email === createdBy)?.role).not.toBe('employee');
      }
    },
  );

  it('show an Employee some of the active ones, not all (§5)', () => {
    for (const { slug, people } of demoCompanies) {
      const active = (demoProjects[slug] ?? []).filter(({ status }) => status === 'active');
      const employee = people.find((person) => person.role === 'employee')?.email ?? '';
      const theirs = active.filter(({ members }) => members.includes(employee));
      expect(theirs.length).toBeGreaterThan(0);
      expect(theirs.length).toBeLessThan(active.length);
    }
  });
});
