// The demo projects, tasks and comments are made up, fit the forms' own checks, and name only people,
// customers, projects and tasks of their own demo company.
import { describe, expect, it } from 'vitest';
import { commentBody } from '../../../shared/tasks/comment.ts';
import { projectBody, projectStatuses } from '../../../shared/tasks/project.ts';
import { taskBody, taskPriorities, taskStatuses } from '../../../shared/tasks/task.ts';
import { demoCustomers } from '../customers/seed.ts';
import { demoCompanies } from '../identity/seed.ts';
import { demoComments, demoProjects, demoTasks } from './seed.ts';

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

  it('give the dashboard something to show: every Owner and Manager, and an Employee, has one due', () => {
    for (const { slug, people } of demoCompanies) {
      const due = (demoTasks[slug] ?? []).filter(
        (task) => task.status !== 'done' && task.due !== null && task.due <= 0,
      );
      const theirs = people.filter(({ email }) => due.some(({ assignee }) => assignee === email));
      for (const person of people) {
        if (person.role !== 'employee') expect(theirs, person.name).toContain(person);
      }
      expect(theirs.map(({ role }) => role)).toContain('employee');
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

describe('the demo comments', () => {
  it('are in both demo companies: a conversation, and one that was changed', () => {
    expect(Object.keys(demoComments)).toEqual(demoCompanies.map((company) => company.slug));
    for (const comments of Object.values(demoComments)) {
      expect(comments.some(({ edited }) => edited)).toBe(true);
      const talks = comments.filter(({ task, by }) =>
        comments.some((other) => other.task === task && other.by !== by),
      );
      expect(talks.length).toBeGreaterThan(0);
    }
  });

  it.each(demoCompanies.map((company) => [company.slug, company] as const))(
    '%s: each is valid, by someone who can open the task (§5), and in the past',
    (slug, { people }) => {
      const tasks = demoTasks[slug] ?? [];
      const last = new Map<string, number>();
      for (const { task: title, by, after, body } of demoComments[slug] ?? []) {
        expect(commentBody.parse({ body })).toEqual({ body });
        const index = tasks.findIndex((task) => task.title === title);
        const task = tasks[index];
        if (task === undefined) throw new Error(`no demo task ${title}`);
        const role = people.find(({ email }) => email === by)?.role;
        expect([title, role]).not.toEqual([title, undefined]);
        const project = (demoProjects[slug] ?? []).find(({ name }) => name === task.project);
        const sees =
          role !== 'employee' || task.assignee === by || project?.members.includes(by) === true;
        expect([title, by, sees]).toEqual([title, by, true]);
        // How long ago the seed creates the task, in hours, and an hour to spare for a change.
        const age =
          task.finished === undefined ? (tasks.length - index) * 60 : (task.finished + 7) * 24;
        expect(after + 1).toBeLessThan(age);
        expect(after).toBeGreaterThan(last.get(title) ?? 0);
        last.set(title, after);
      }
    },
  );
});
