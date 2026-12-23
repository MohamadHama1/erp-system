// The demo projects and tasks are made up, fit the forms' own checks, and name only people,
// customers and projects of their own demo company.
import { describe, expect, it } from 'vitest';
import { projectBody, projectStatuses } from '../../../shared/tasks/project.ts';
import { taskBody, taskPriorities, taskStatuses } from '../../../shared/tasks/task.ts';
import { demoCustomers } from '../customers/seed.ts';
import { demoCompanies } from '../identity/seed.ts';
import { demoProjects, demoTasks } from './seed.ts';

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

describe('the demo tasks', () => {
  it('are in both demo companies, in every status and priority, late and without a date', () => {
    expect(Object.keys(demoTasks)).toEqual(demoCompanies.map((company) => company.slug));
    for (const tasks of Object.values(demoTasks)) {
      const values = <T>(of: (task: (typeof tasks)[number]) => T) => new Set(tasks.map(of));
      expect(values((task) => task.status)).toEqual(new Set(taskStatuses));
      expect(values((task) => task.priority)).toEqual(new Set(taskPriorities));
      const open = tasks.filter((task) => task.status !== 'done');
      expect(open.some(({ due }) => due !== null && due < 0)).toBe(true);
      expect(open.some(({ due }) => due === 0)).toBe(true);
      expect(open.some(({ due }) => due === null)).toBe(true);
      expect(open.some(({ assignee }) => assignee === undefined)).toBe(true);
    }
  });

  it.each(demoCompanies.map((company) => [company.slug, company] as const))(
    '%s: each is valid, and nobody has one they can’t open (§5)',
    (slug, { people }) => {
      const roleOf = (email: string) => people.find((person) => person.email === email)?.role;
      for (const task of demoTasks[slug] ?? []) {
        const { title, description, priority, status, assignee, createdBy } = task;
        const input = { title, description, priority, status };
        const none = { projectId: null, assigneeId: null, dueOn: null };
        expect(taskBody.parse({ ...input, ...none })).toEqual({ ...input, ...none });
        // Finished tasks were finished at some time, and only those.
        expect([title, task.finished !== undefined]).toEqual([title, status === 'done']);
        const project = (demoProjects[slug] ?? []).find(({ name }) => name === task.project);
        if (task.project !== undefined) expect([title, project]).not.toEqual([title, undefined]);
        // Nothing is open in a project that's finished or archived.
        if (status !== 'done')
          expect([title, project?.status ?? 'active']).toEqual([title, 'active']);
        for (const email of [createdBy, ...(assignee === undefined ? [] : [assignee])]) {
          const role = roleOf(email);
          expect([title, role]).not.toEqual([title, undefined]);
          if (role !== 'employee') continue;
          const sees =
            project === undefined ? createdBy === assignee : project.members.includes(email);
          expect([title, email, sees]).toEqual([title, email, true]);
        }
      }
    },
  );
});
