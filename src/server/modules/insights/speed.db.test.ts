// The dashboard with 10,000 customers, invoices, tasks and expenses and 20,000 appointments
// (SPEC-insights §13, T53), and as many in another company, so the time includes keeping them apart.
// It answers within 300 ms, 95 times out of 100, through the real route, for each role. What comes
// back is checked against what was made. All made up.
import { randomUUID } from 'node:crypto';
import type { MySqlTable } from 'drizzle-orm/mysql-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { addDays } from '../../../shared/days.ts';
import { dashboardListSize, type Dashboard } from '../../../shared/insights/dashboard.ts';
import {
  appointmentPeople,
  appointments,
  customers,
  expenses,
  invoices,
  leaveRequests,
  tasks,
} from '../../db/schema/index.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { leaveFields } from '../staff/leave-fields.ts';

const perCompany = 10_000;
const appointmentCount = 20_000;
const peopleCount = 50;
const budgetMs = 300;
const runs = 20;
// Runs that all stay just within the budget take longer than Vitest's 5 s, so the budget decides.
vi.setConfig({ testTimeout: 30_000 });
/** A Wednesday, 10:00 in Stockholm. */
const now = Date.parse('2027-01-13T09:00:00.000Z');
const today = '2027-01-13';
const hour = 60 * 60_000;

type InvoiceRow = typeof invoices.$inferInsert;
type TaskRow = typeof tasks.$inferInsert;
type AppointmentRow = typeof appointments.$inferInsert;
interface Made {
  people: readonly Person[];
  invoices: InvoiceRow[];
  tasks: TaskRow[];
  appointments: AppointmentRow[];
  waitingExpenses: number;
}

let t: IdentityApp;
let made: Made;
let sessions: Record<'owner' | 'manager' | 'employee', string>;

async function insert<T extends MySqlTable>(table: T, rows: T['$inferInsert'][]): Promise<void> {
  for (let start = 0; start < rows.length; start += 1000) {
    await t.db.insert(table).values(rows.slice(start, start + 1000));
  }
}

async function fill(companyId: string, people: readonly Person[]): Promise<Made> {
  const stamps = { createdAt: new Date(now), updatedAt: new Date(now) };
  const person = (i: number) => people[i % people.length]?.id ?? '';
  const each = <T>(length: number, make: (i: number) => T) =>
    Array.from({ length }, (_, i) => make(i));

  const customerRows = each(perCompany, (i) => ({
    id: randomUUID(),
    companyId,
    kind: 'company' as const,
    name: `Kund ${i} AB`,
    country: 'SE' as const,
    ...stamps,
  }));
  // Eight years of them. Three of four are paid ten days later, so many are open and overdue.
  const invoiceRows = each(perCompany, (i): InvoiceRow => {
    const datedOn = addDays(today, -Math.floor((i * 2900) / perCompany));
    const net = 100 + ((i * 6007) % 900_000);
    const paidOn = addDays(datedOn, 10);
    return {
      id: randomUUID(),
      companyId,
      kind: 'invoice',
      customerId: customerRows[i]?.id ?? null,
      number: `F-${i}`,
      datedOn,
      supplyFrom: datedOn,
      supplyTo: datedOn,
      dueOn: addDays(datedOn, 30),
      paidOn: i % 4 !== 3 && paidOn <= today ? paidOn : null,
      paymentTermsDays: 30,
      language: 'sv',
      net,
      vat: Math.round(net / 4),
      total: net + Math.round(net / 4),
      ...stamps,
    };
  });
  const taskRows = each(perCompany, (i): TaskRow => {
    const status = i % 3 === 0 ? 'todo' : 'done';
    return {
      id: randomUUID(),
      companyId,
      title: `Uppgift ${i}`,
      assigneeUserId: person(i),
      dueOn: addDays(today, 20 - (i % 200)),
      priority: 'normal',
      status,
      doneAt: status === 'done' ? new Date(now) : null,
      ...stamps,
    };
  });
  // 80 a day, all through the day.
  const appointmentRows = each(appointmentCount, (i): AppointmentRow => {
    const startsAt = new Date(
      now + (Math.floor(i / 80) - 200) * 24 * hour + ((i % 80) - 30) * 0.15 * hour,
    );
    return {
      id: randomUUID(),
      companyId,
      title: `Besök ${i}`,
      startsAt,
      endsAt: new Date(startsAt.getTime() + hour),
      ...stamps,
    };
  });
  const fields = leaveFields(createFieldCipher(t.config.dataKey));
  const leaveRows = each(1000, (i): typeof leaveRequests.$inferInsert => {
    const id = randomUUID();
    const firstDay = addDays(today, i % 300);
    return {
      id,
      companyId,
      userId: person(i),
      type: fields.sealType({ id, companyId }, 'vacation'),
      firstDay,
      firstPart: 'morning',
      lastDay: firstDay,
      lastPart: 'afternoon',
      status: i % 2 === 0 ? 'pending' : 'approved',
      deleteOn: addDays(firstDay, 1000),
      ...stamps,
    };
  });
  const expenseRows = each(perCompany, (i): typeof expenses.$inferInsert => ({
    id: randomUUID(),
    companyId,
    spentOn: addDays(today, -(i % 2900)),
    supplier: `Butik ${i % 700}`,
    description: `Påhittat inköp nummer ${i}`,
    amount: 100 + i,
    vatRate: 2500,
    vatAmount: 20,
    paidBy: 'company',
    status: i % 49 === 0 ? 'waiting' : 'approved',
    createdBy: person(i),
    ...stamps,
  }));

  await insert(customers, customerRows);
  await insert(invoices, invoiceRows);
  await insert(tasks, taskRows);
  await insert(appointments, appointmentRows);
  await insert(
    appointmentPeople,
    appointmentRows.map(({ id }, i) => ({
      id: randomUUID(),
      companyId,
      appointmentId: id,
      userId: person(i),
    })),
  );
  await insert(leaveRequests, leaveRows);
  await insert(expenses, expenseRows);
  return {
    people,
    invoices: invoiceRows,
    tasks: taskRows,
    appointments: appointmentRows,
    waitingExpenses: expenseRows.filter(({ status }) => status === 'waiting').length,
  };
}

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  await t.clockTo(now);
  const companies: Made[] = [];
  for (const slug of ['nordvik-lund', 'bergmann-haustechnik']) {
    const companyId = await t.addCompany(slug, slug);
    const people: Person[] = [];
    for (let i = 0; i < peopleCount; i += 1) {
      const person = await t.addPerson(`Person ${i}`, `person${i}@${slug}.example`);
      await t.addMember(companyId, person.id, (['owner', 'manager'] as const)[i] ?? 'employee');
      people.push(person);
    }
    companies.push(await fill(companyId, people));
  }
  const [first] = companies;
  const [owner, manager, employee] = first?.people ?? [];
  if (!first || !owner || !manager || !employee) throw new Error('no company was made');
  made = first;
  sessions = {
    owner: await t.signIn('nordvik-lund', owner),
    manager: await t.signIn('nordvik-lund', manager),
    employee: await t.signIn('nordvik-lund', employee),
  };
}, 180_000);
afterAll(() => t.close());

describe('the dashboard with years of data', () => {
  it.each([
    ['owner', 0],
    ['manager', 1],
    ['employee', 2],
  ] as const)('answers the %s within 300 ms (p95)', async (role, i) => {
    const ask = () =>
      t.request('GET', '/api/c/nordvik-lund/dashboard', { cookies: [sessions[role]] });
    const answer = (await ask()).json<Dashboard>();

    const me = made.people[i]?.id;
    const mine = made.tasks.filter(
      (one) => one.assigneeUserId === me && one.status === 'todo' && (one.dueOn ?? '') <= today,
    );
    expect(mine.length).toBeGreaterThan(dashboardListSize);
    expect(answer.tasks.total).toBe(mine.length);
    expect(answer.tasks.items).toHaveLength(dashboardListSize);

    const inTheDay = made.appointments.filter(
      ({ startsAt, endsAt }, n) =>
        startsAt.getTime() < Date.parse('2027-01-13T23:00:00Z') &&
        endsAt.getTime() > Date.parse('2027-01-12T23:00:00Z') &&
        (role !== 'employee' || made.people[n % peopleCount]?.id === me),
    );
    expect(inTheDay.length).toBeGreaterThan(0);
    expect(answer.appointments.total).toBe(inTheDay.length);
    expect(answer.appointments.left).toBe(
      inTheDay.filter(({ endsAt }) => endsAt.getTime() > now).length,
    );

    if (role === 'employee') {
      expect(answer).not.toHaveProperty('waiting');
    } else {
      const sumOf = (rows: InvoiceRow[], key: 'net' | 'total') =>
        rows.reduce((sum, row) => sum + (row[key] ?? 0), 0);
      const open = made.invoices.filter(({ paidOn }) => paidOn === null);
      const overdue = open.filter(({ dueOn }) => (dueOn ?? '') < today);
      const month = made.invoices.filter(({ paidOn }) => paidOn?.startsWith('2027-01') === true);
      expect(answer.openInvoices).toEqual({ count: open.length, amount: sumOf(open, 'total') });
      expect(answer.waiting).toMatchObject({
        overdue: { count: overdue.length, amount: sumOf(overdue, 'total') },
        expenses: made.waitingExpenses,
      });
      expect(answer.income).toBe(sumOf(month, 'net'));
      expect(answer.waiting?.leave).toBe(role === 'owner' ? 480 : 0);
    }

    await ask();
    const times: number[] = [];
    for (let run = 0; run < runs; run += 1) {
      const start = performance.now();
      const res = await ask();
      times.push(performance.now() - start);
      expect(res.statusCode).toBe(200);
    }
    times.sort((a, b) => a - b);
    const time = times[Math.ceil(runs * 0.95) - 1] ?? Infinity;
    expect(time, `${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });
});
