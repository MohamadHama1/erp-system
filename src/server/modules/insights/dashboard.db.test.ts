// The dashboard against the test database (SPEC-insights §3, §4, §12, §13, T53): what each role's
// answer has and hasn't, worked out by hand from what's made through the app's own routes, and
// numbers that agree with the lists and the overview they lead to. The cross-company half is
// tests/tenancy.db.test.ts too. Everyone here is made up.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { IdentityApp } from '../../../../tests/setup/identity-app.ts';
import {
  createSalesApp,
  day,
  line,
  now,
  refusal,
  swedish,
  type SalesApp,
  type Who,
} from '../../../../tests/setup/sales-app.ts';
import type { AppointmentInput } from '../../../shared/calendar/appointment.ts';
import type { ExpenseInput, ExpensePage } from '../../../shared/finance/expense.ts';
import type { Overview } from '../../../shared/finance/overview.ts';
import type { Dashboard } from '../../../shared/insights/dashboard.ts';
import type {
  Invoice,
  InvoiceInput,
  InvoicePage,
  InvoiceReview,
} from '../../../shared/sales/invoice.ts';
import type { LeavePage } from '../../../shared/staff/leave.ts';
import { emptyTask, type TaskInput, type TaskPage } from '../../../shared/tasks/task.ts';
import {
  appointments,
  expenses,
  leaveRequests,
  memberships,
  notifications,
  projects,
  securityEvents,
  sessions,
  staffProfiles,
  tasks,
} from '../../db/schema/index.ts';

let app: SalesApp;
let t: IdentityApp;
let lindholm: string;
let hansen: string;
/** Everyone at the Swedish company, and Katrin at the German one, by their membership. */
let member: Record<Who | 'sara', string>;
let saraId: string;
let sara: string;

const request: SalesApp['request'] = (...args) => app.request(...args);
const asSara = (method: 'GET' | 'POST', path: string, payload?: object) =>
  t.request(method, `/api/c/${swedish}${path}`, {
    cookies: [sara],
    ...(payload === undefined ? {} : { payload }),
  });
async function ok<T>(asked: ReturnType<SalesApp['request']>): Promise<T> {
  const res = await asked;
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json<T>();
}
const dashboard = (who: Who = 'astrid') => ok<Dashboard>(request('GET', '/dashboard', who));

/** An invoice that has gone out: 7.5 hours at 850 kr, so 6,375 kr and 1,593.75 kr VAT. */
async function issued(over: Partial<InvoiceInput> = {}, who: Who = 'johan'): Promise<Invoice> {
  const supply = new Date(t.clock.now).toISOString().slice(0, 10);
  const { id, updatedAt } = await ok<Invoice>(
    request('POST', '/invoices', who, {
      customerId: who === 'katrin' ? hansen : lindholm,
      lines: [line()],
      supplyFrom: supply,
      supplyTo: supply,
      paymentTermsDays: 30,
      reference: null,
      text: null,
      language: who === 'katrin' ? 'de' : 'sv',
      ...over,
    }),
  );
  const { printed, confirm } = await ok<InvoiceReview>(
    request('GET', `/invoices/${id}/review`, who),
  );
  return ok(
    request('POST', `/invoices/${id}/issue`, who, { updatedAt, printed, confirmed: confirm }),
  );
}
const pay = ({ id, updatedAt }: Invoice, paidOn: string) =>
  ok<Invoice>(request('POST', `/invoices/${id}/payment`, 'johan', { paidOn, updatedAt }));
async function cancelled({ id, updatedAt }: Invoice): Promise<Invoice> {
  await t.db.update(sessions).set({ reauthenticatedAt: new Date(t.clock.now) });
  return ok(request('POST', `/invoices/${id}/cancel`, 'astrid', { updatedAt }));
}
const each = 637_500;
const eachWithVat = 796_875;

const task = (title: string, dueOn: string | null, over: Partial<TaskInput> = {}) =>
  ok<{ id: string }>(
    request('POST', '/tasks', 'astrid', {
      ...emptyTask,
      title,
      dueOn,
      assigneeId: member.layla,
      ...over,
    }),
  );
const appointment = (
  title: string,
  [from, to]: readonly [string, string],
  people: readonly (keyof typeof member)[],
  over: Partial<AppointmentInput> = {},
) =>
  ok<{ id: string }>(
    request('POST', '/appointments', 'astrid', {
      title,
      from,
      to,
      personIds: people.map((who) => member[who]),
      customerId: null,
      place: null,
      notes: null,
      despiteConflicts: true,
      ...over,
    }),
  );
const at = (from: string, to: string) => [`2027-01-13T${from}`, `2027-01-13T${to}`] as const;
/** An expense that waits unless an Owner enters it. */
const spent = (who: Who, over: Partial<ExpenseInput> = {}) =>
  ok<{ id: string; status: string }>(
    request('POST', '/expenses', who, {
      spentOn: '2027-01-12',
      supplier: 'Bygghuset i Lund',
      amount: 125_000,
      vatRate: 'standard',
      description: 'Skruv och beslag',
      paidBy: null,
      receiptFrom: null,
      ...over,
    }),
  );
const vacation = {
  type: 'vacation',
  firstDay: '2027-02-08',
  firstPart: 'morning',
  lastDay: '2027-02-12',
  lastPart: 'afternoon',
  comment: 'Skiing with the kids',
};
/** Johan is Layla's manager. Sara has none, so only an Owner decides about hers. */
async function giveManagers() {
  const stamp = new Date(now);
  for (const [userId, managerUserId] of [
    [app.people.layla.id, app.people.johan.id],
    [saraId, null],
  ] as const) {
    await t.db.insert(staffProfiles).values({
      id: randomUUID(),
      companyId: app.companyIds[swedish],
      userId,
      managerUserId,
      createdAt: stamp,
      updatedAt: stamp,
    });
  }
}

beforeAll(async () => {
  app = await createSalesApp();
  ({ t } = app);
  const person = await t.addPerson('Sara Holm', 'sara@nordvik-lund.example');
  await t.addMember(app.companyIds[swedish], person.id, 'employee');
  saraId = person.id;
  sara = await t.signIn(swedish, person);
  const rows = await t.db.select().from(memberships);
  const of = (userId: string) => rows.find((row) => row.userId === userId)?.id ?? '';
  member = {
    astrid: of(app.people.astrid.id),
    johan: of(app.people.johan.id),
    layla: of(app.people.layla.id),
    katrin: of(app.people.katrin.id),
    sara: of(saraId),
  };
});
afterAll(() => t.close());
beforeEach(async () => {
  for (const table of [expenses, tasks, projects, appointments, leaveRequests, staffProfiles]) {
    await t.db.delete(table);
  }
  ({ lindholm, hansen } = await app.startOver());
  await giveManagers();
  await t.db.delete(notifications);
});

describe('what a role gets (ADM-1)', () => {
  beforeEach(async () => {
    await issued();
    await spent('layla');
    await ok(request('POST', '/leave', 'layla', vacation));
  });

  it('is everything for Owners and Managers', async () => {
    for (const who of ['astrid', 'johan'] as const) {
      expect(Object.keys(await dashboard(who)).sort()).toEqual([
        'appointments',
        'income',
        'openInvoices',
        'tasks',
        'today',
        'waiting',
      ]);
    }
  });

  it('is the day and nothing else for an Employee', async () => {
    await task('Order the paint', '2027-01-13');
    await appointment('Site visit', at('13:00', '14:00'), ['layla', 'johan'], { place: 'Malmö' });
    const answer = await dashboard('layla');
    expect(answer).toEqual({
      today: '2027-01-13',
      tasks: {
        total: 1,
        items: [
          {
            id: expect.any(String) as string,
            title: 'Order the paint',
            dueOn: '2027-01-13',
            due: 'today',
            priority: 'normal',
            project: null,
          },
        ],
      },
      appointments: {
        total: 1,
        left: 1,
        items: [
          {
            id: expect.any(String) as string,
            title: 'Site visit',
            from: '2027-01-13T13:00',
            to: '2027-01-13T14:00',
            place: 'Malmö',
          },
        ],
      },
    });
  });

  it('follows the role at once when it changes', async () => {
    const isLayla = eq(memberships.userId, app.people.layla.id);
    await t.db.update(memberships).set({ role: 'manager' }).where(isLayla);
    expect(await dashboard('layla')).toHaveProperty('openInvoices.count', 1);
    await t.db.update(memberships).set({ role: 'employee' }).where(isLayla);
    expect(await dashboard('layla')).not.toHaveProperty('openInvoices');
  });

  it('is refused without a session, and with anything but the workspace', async () => {
    const path = `/api/c/${swedish}/dashboard`;
    expect((await t.request('GET', path, { cookies: [] })).statusCode).toBe(401);
    for (const query of ['?role=owner', `?user=${app.people.astrid.id}`, '?date=2027-01-01']) {
      const res = await request('GET', `/dashboard${query}`, 'layla');
      expect(refusal(res), query).toEqual([422, 'VALIDATION_FAILED']);
    }
  });

  it('is kept by nobody, and leaves no name, title or amount in any log (LOG-2)', async () => {
    await task('Order the paint', '2027-01-13', { assigneeId: member.astrid });
    await appointment('Site visit', at('13:00', '14:00'), ['layla'], { place: 'Malmö' });
    const res = await request('GET', '/dashboard', 'astrid');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatch(/Order the paint.*Site visit.*Layla Haddad.*796875/);
    const kept = t.logText() + JSON.stringify(await t.db.select().from(securityEvents));
    expect(kept).toContain('/dashboard');
    expect(kept).not.toMatch(/Order the paint|Site visit|Malmö|Layla|Lindholm|Skiing|796875/);
  });
});

describe('the figures', () => {
  it('are zeros for a new company', async () => {
    expect(await dashboard()).toEqual({
      today: '2027-01-13',
      waiting: { overdue: { count: 0, amount: 0 }, leave: 0, expenses: 0 },
      tasks: { total: 0, items: [] },
      appointments: { total: 0, left: 0, items: [] },
      income: 0,
      openInvoices: { count: 0, amount: 0 },
    });
  });

  it('count what is open and what is overdue, incl. VAT', async () => {
    await issued({ paymentTermsDays: 10 }); // due on the 23rd
    await issued({ paymentTermsDays: 30 });
    await pay(await issued(), '2027-01-13');
    await cancelled(await issued());
    await ok(
      request('POST', '/invoices', 'johan', {
        customerId: lindholm,
        lines: [line()],
        supplyFrom: null,
        supplyTo: null,
        paymentTermsDays: 30,
        reference: null,
        text: null,
        language: 'sv',
      }),
    ); // a draft
    const open = { count: 2, amount: 2 * eachWithVat };
    const none = { count: 0, amount: 0 };
    expect(await dashboard()).toMatchObject({ openInvoices: open, waiting: { overdue: none } });

    // On its due date an invoice isn't late yet. The day after, it is.
    await app.setClock(now + 10 * day);
    expect(await dashboard()).toMatchObject({ openInvoices: open, waiting: { overdue: none } });
    await app.setClock(now + 11 * day);
    expect(await dashboard()).toMatchObject({
      openInvoices: open,
      waiting: { overdue: { count: 1, amount: eachWithVat } },
    });

    const list = await ok<InvoicePage>(
      request('POST', '/invoices/search', 'johan', {
        search: '',
        status: 'overdue',
        customerId: null,
        year: null,
        page: 1,
      }),
    );
    expect(list.total).toBe(1); // what the number leads to
  });

  it('have this month’s income without VAT, the same as the overview’s', async () => {
    const early = await issued();
    await pay(early, '2027-01-13');
    const repaid = await pay(await issued(), '2027-01-13');
    const back = await cancelled(repaid);
    await issued(); // not paid
    expect((await dashboard()).income).toBe(2 * each); // what came in, until it's paid back
    await ok(
      request('POST', `/invoices/${back.id}/payment`, 'johan', {
        paidOn: '2027-01-13',
        updatedAt: back.updatedAt,
      }),
    );
    const { income } = await dashboard();
    expect(income).toBe(each);
    const overview = await ok<Overview>(request('GET', '/finance/overview', 'astrid'));
    expect(overview.months.find(({ month }) => month === '2027-01')?.income).toBe(income);

    // The next month starts at midnight in Stockholm, an hour before it does in UTC.
    await app.setClock(Date.parse('2027-01-31T22:59:00.000Z'));
    expect((await dashboard()).income).toBe(each);
    await app.setClock(Date.parse('2027-01-31T23:00:00.000Z'));
    expect(await dashboard()).toMatchObject({ today: '2027-02-01', income: 0 });
  });

  it('are each company’s own', async () => {
    await issued();
    await issued({ paymentTermsDays: 14 }, 'katrin');
    await issued({ paymentTermsDays: 14 }, 'katrin');
    expect((await dashboard('astrid')).openInvoices?.count).toBe(1);
    expect((await dashboard('katrin')).openInvoices?.count).toBe(2);
  });
});

describe('what waits', () => {
  it('counts the leave this person decides on, and says nothing about whose or why', async () => {
    await ok(request('POST', '/leave', 'layla', vacation));
    await ok(asSara('POST', '/leave', vacation));
    await ok(request('POST', '/leave', 'johan', vacation));
    // Sick leave needs nobody's decision.
    await ok(
      request('POST', '/leave', 'layla', {
        type: 'sick',
        firstDay: '2027-01-12',
        lastDay: '2027-01-13',
      }),
    );
    for (const [who, waits] of [
      ['astrid', 3],
      ['johan', 1], // Layla's: Sara isn't on his team, and his own isn't his to decide
    ] as const) {
      const res = await request('GET', '/dashboard', who);
      expect(res.json<Dashboard>().waiting?.leave, who).toBe(waits);
      expect(res.body, who).not.toMatch(/Layla|Sara|Skiing|vacation|sick/i);
      const list = await ok<LeavePage>(
        request('GET', '/leave?view=team&status=pending&page=1', who),
      );
      expect(list.total, who).toBe(waits);
    }
  });

  it('counts the expenses this person decides on: never a Manager’s own', async () => {
    await spent('layla');
    await spent('johan', { paidBy: member.johan });
    expect((await dashboard('astrid')).waiting?.expenses).toBe(2);
    expect((await dashboard('johan')).waiting?.expenses).toBe(1);
    // The list shows both, since a Manager may see everyone's.
    const list = await ok<ExpensePage>(
      request('POST', '/expenses/search', 'johan', {
        search: '',
        status: 'waiting',
        month: null,
        person: null,
        page: 1,
      }),
    );
    expect(list.total).toBe(2);
    for (const { id, paidBy } of list.items) {
      const one = await ok<{ actions: string[] }>(request('GET', `/expenses/${id}`, 'johan'));
      expect(one.actions.includes('approve')).toBe(paidBy.payer === 'company');
    }
  });
});

describe('my tasks', () => {
  it('are the person’s own open ones, due today or overdue, the longest overdue first', async () => {
    await task('Today, urgent', '2027-01-13', { priority: 'urgent' });
    await task('Today', '2027-01-13');
    await task('Yesterday', '2027-01-12');
    await task('Last week', '2027-01-06');
    await task('Tomorrow', '2027-01-14');
    await task('No day', null);
    await task('Finished', '2027-01-12', { status: 'done' });
    await task('Started', '2027-01-11', { status: 'in_progress' });
    await task('Johan’s', '2027-01-12', { assigneeId: member.johan });
    await task('Nobody’s', '2027-01-12', { assigneeId: null });
    const { tasks: mine } = await dashboard('layla');
    expect(mine.items.map(({ title, due }) => [title, due])).toEqual([
      ['Last week', 'overdue'],
      ['Started', 'overdue'],
      ['Yesterday', 'overdue'],
      ['Today, urgent', 'today'],
      ['Today', 'today'],
    ]);
    expect(mine.total).toBe(5);
    // An Owner's are their own too, not everyone's.
    expect((await dashboard('astrid')).tasks).toEqual({ total: 0, items: [] });
  });

  it('are at most eight, with how many there are', async () => {
    for (let i = 0; i < 10; i++) await task(`Task ${i}`, `2027-01-0${(i % 9) + 1}`);
    const { tasks: mine } = await dashboard('layla');
    expect(mine.items).toHaveLength(8);
    expect(mine.total).toBe(10);
  });

  it('name their project, and leave out what is in an archived one, as the list does', async () => {
    const project = async (name: string) =>
      (
        await ok<{ id: string }>(
          request('POST', '/projects', 'astrid', {
            name,
            description: null,
            customerId: null,
            memberIds: [member.layla],
          }),
        )
      ).id;
    const [going, over] = [await project('Kitchen'), await project('Old job')];
    await task('In a project', '2027-01-13', { projectId: going });
    await task('In the old one', '2027-01-13', { projectId: over });
    await t.db.update(projects).set({ status: 'archived' }).where(eq(projects.id, over));
    const { tasks: mine } = await dashboard('layla');
    expect(mine).toMatchObject({ total: 1, items: [{ project: 'Kitchen' }] });
    const list = await ok<TaskPage>(request('GET', '/tasks?due=today&page=1', 'layla'));
    expect(list.total).toBe(1);
  });
});

describe('today', () => {
  // It's 10:00 in Stockholm.
  beforeEach(async () => {
    await appointment('Over', at('08:00', '09:00'), ['layla']);
    await appointment('Ends now', at('09:00', '10:00'), ['layla']);
    await appointment('Going on', at('09:30', '10:30'), ['johan', 'sara']);
    await appointment('Later', at('15:00', '16:00'), ['layla', 'johan']);
    await appointment('Tomorrow', ['2027-01-14T00:00', '2027-01-14T01:00'], ['layla']);
    await appointment('Since yesterday', ['2027-01-12T20:00', '2027-01-13T12:00'], ['johan']);
    await appointment('Until midnight', ['2027-01-12T20:00', '2027-01-13T00:00'], ['layla']);
  });

  it('shows Owners and Managers everyone’s that aren’t over, with who is there', async () => {
    for (const who of ['astrid', 'johan'] as const) {
      const { appointments: seen } = await dashboard(who);
      expect(seen).toMatchObject({ total: 5, left: 3 });
      expect(seen.items.map(({ title, people }) => [title, [...(people ?? [])].sort()])).toEqual([
        ['Since yesterday', ['Johan Ek']],
        ['Going on', ['Johan Ek', 'Sara Holm']],
        ['Later', ['Johan Ek', 'Layla Haddad']],
      ]);
    }
  });

  it('shows an Employee their own, without who else is there', async () => {
    const res = await request('GET', '/dashboard', 'layla');
    expect(res.json<Dashboard>().appointments).toMatchObject({
      total: 3,
      left: 1,
      items: [{ title: 'Later', from: '2027-01-13T15:00', to: '2027-01-13T16:00' }],
    });
    expect(res.body).not.toMatch(/Going on|Since yesterday|Johan|Sara/);
  });

  it('is at most eight, with how many are left', async () => {
    for (let i = 0; i < 7; i++) await appointment(`More ${i}`, at('17:00', '18:00'), ['astrid']);
    const { appointments: seen } = await dashboard();
    expect(seen.items).toHaveLength(8);
    expect(seen).toMatchObject({ total: 12, left: 10 });
  });
});
