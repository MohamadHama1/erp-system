// The reports against the test database (SPEC-insights §3, §5, §12, §13, T54): sums worked out by hand
// from invoices made through the app's own routes, and the same sums as in the monthly overview, the
// dashboard and the invoice list. Also who may see them (ADM-1), deleted customers, New Year at the
// company, and the small-business exemption. The cross-company half is tests/tenancy.db.test.ts too.
// Everyone here is made up.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { IdentityApp } from '../../../../tests/setup/identity-app.ts';
import {
  createSalesApp,
  german,
  line,
  now,
  refusal,
  swedish,
  type SalesApp,
  type Who,
} from '../../../../tests/setup/sales-app.ts';
import type { Overview } from '../../../shared/finance/overview.ts';
import type { Dashboard } from '../../../shared/insights/dashboard.ts';
import type { Reports } from '../../../shared/insights/reports.ts';
import type {
  Invoice,
  InvoiceInput,
  InvoicePage,
  InvoiceReview,
} from '../../../shared/sales/invoice.ts';
import { notifications, securityEvents, sessions } from '../../db/schema/index.ts';

let app: SalesApp;
let t: IdentityApp;
let lindholm: string;
let hansen: string;

const request: SalesApp['request'] = (...args) => app.request(...args);
async function ok<T>(asked: ReturnType<SalesApp['request']>): Promise<T> {
  const res = await asked;
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json<T>();
}
const reports = (who: Who = 'astrid') => ok<Reports>(request('GET', '/reports', who));
/** Moves the clock to 10 in the morning of a day, in UTC. */
const on = (day: string) => app.setClock(Date.parse(`${day}T10:00:00.000Z`));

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
const pay = ({ id, updatedAt }: Invoice, paidOn: string, who: Who = 'johan') =>
  ok<Invoice>(request('POST', `/invoices/${id}/payment`, who, { paidOn, updatedAt }));
const today = () => new Date(t.clock.now).toISOString().slice(0, 10);
/** An invoice of so many whole kronor or euros without VAT, issued and paid today. */
const earned = async (customerId: string, amount: number, who: Who = 'johan') =>
  pay(
    await issued({ customerId, lines: [line({ quantity: 1000, unitPrice: amount * 100 })] }, who),
    today(),
    who,
  );
/** Another customer of the Swedish company, with the address an invoice needs. */
const customer = (name: string, kind: 'company' | 'person' = 'company') =>
  app.addCustomer(swedish, name, {
    kind,
    street: 'Storgatan 1',
    postalCode: '222 22',
    city: 'Lund',
  });
const freshCode = () => t.db.update(sessions).set({ reauthenticatedAt: new Date(t.clock.now) });
/** Its cancellation invoice. */
async function cancelled({ id, updatedAt }: Invoice): Promise<Invoice> {
  await freshCode();
  return ok(request('POST', `/invoices/${id}/cancel`, 'astrid', { updatedAt }));
}
async function deleteCustomer(id: string, name: string) {
  await freshCode();
  await ok(request('POST', `/privacy/customers/${id}/erase`, 'astrid', { name }));
}
const each = 637_500;
const eachWithVat = 796_875;
const nothing = { count: 0, amount: 0 };

/** The months that aren't zero. */
const months = ({ income }: Reports) =>
  Object.fromEntries(
    income.months.filter((one) => one.income !== 0).map((one) => [one.month, one.income]),
  );
/** What each age group has: the number and the amount. */
const ages = ({ openInvoices: { groups } }: Reports) =>
  groups.map(({ count, amount }) => [count, amount]);

beforeAll(async () => {
  app = await createSalesApp();
  ({ t } = app);
});
afterAll(() => t.close());
beforeEach(async () => {
  ({ lindholm, hansen } = await app.startOver());
  await t.db.delete(notifications);
});

describe('who sees them (ADM-1)', () => {
  it('is Owners and Managers, with the same answer', async () => {
    await pay(await issued(), '2027-01-13');
    await issued();
    const answer = {
      thisMonth: '2027-01',
      income: { months: expect.any(Array) as unknown, total: each },
      customers: {
        top: [{ id: lindholm, name: 'Lindholm Bygg AB', income: each, share: 1 }],
        other: null,
        deleted: null,
        total: each,
      },
      openInvoices: {
        groups: [
          { group: 'notDue', count: 1, amount: eachWithVat },
          { group: 'upTo30', ...nothing },
          { group: 'upTo60', ...nothing },
          { group: 'over60', ...nothing },
        ],
        total: { count: 1, amount: eachWithVat },
      },
    };
    for (const who of ['astrid', 'johan'] as const) expect(await reports(who)).toEqual(answer);
    const all = (await reports()).income.months;
    expect(all.map(({ month }) => month)).toEqual([
      ...['02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m) => `2026-${m}`),
      '2027-01',
    ]);
    expect(all.at(-1)).toEqual({ month: '2027-01', income: each });
  });

  it('is not an Employee: they’re refused, and that’s in the security log', async () => {
    await pay(await issued(), '2027-01-13');
    const denied = await t.storedDuring('access_denied', async () => {
      const res = await request('GET', '/reports', 'layla');
      expect(refusal(res)).toEqual([403, 'FORBIDDEN']);
      expect(res.body).not.toMatch(/637500|Lindholm/);
    });
    expect(denied.map(({ userId }) => userId)).toEqual([app.people.layla.id]);
  });

  it('is nobody without a session, and nothing but the workspace goes in', async () => {
    const path = `/api/c/${swedish}/reports`;
    expect((await t.request('GET', path, { cookies: [] })).statusCode).toBe(401);
    for (const query of ['?year=2026', '?role=owner', `?customerId=${lindholm}`]) {
      expect(refusal(await request('GET', `/reports${query}`, 'astrid')), query).toEqual([
        422,
        'VALIDATION_FAILED',
      ]);
    }
  });

  it('are kept by nobody, and leave no name and no amount in any log (LOG-2)', async () => {
    await pay(await issued(), '2027-01-13');
    const res = await request('GET', '/reports', 'astrid');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatch(/Lindholm Bygg AB.*637500/);
    const kept = t.logText() + JSON.stringify(await t.db.select().from(securityEvents));
    expect(kept).toContain('/reports');
    expect(kept).not.toMatch(/Lindholm|637500/);
  });
});

describe('the last twelve months', () => {
  it('cross New Year, and have what the overview has for each month', async () => {
    await on('2026-01-20');
    await pay(await issued(), '2026-01-20'); // a month too early
    await on('2026-02-10');
    await pay(await issued(), '2026-02-10');
    await on('2026-11-10');
    const paid = await pay(await issued(), '2026-11-10');
    await pay(await issued(), '2026-11-10');
    await cancelled(await issued()); // never paid
    const back = await cancelled(paid);
    await on('2027-01-13');
    await issued(); // not paid
    // Until the money has gone back, it's still there.
    expect(months(await reports())).toEqual({ '2026-02': each, '2026-11': 2 * each });
    await pay(back, '2027-01-08');

    const now = await reports();
    expect(months(now)).toEqual({ '2026-02': each, '2026-11': 2 * each, '2027-01': -each });
    expect(now.income.total).toBe(2 * each);
    for (const year of [2026, 2027]) {
      const overview = await ok<Overview>(
        request('GET', `/finance/overview?year=${year}`, 'astrid'),
      );
      const same = now.income.months.filter(({ month }) => month.startsWith(`${year}`));
      expect(overview.months.filter(({ month }) => month > '2026-01')).toMatchObject(same);
      if (year === 2027) expect(now.customers.total).toBe(overview.total.income);
    }
    const { income } = await ok<Dashboard>(request('GET', '/dashboard', 'astrid'));
    expect(income).toBe(now.income.months.at(-1)?.income);
  });

  it('are the company’s own: at midnight in Stockholm a new month and year start', async () => {
    await app.setClock(Date.parse('2026-12-31T22:59:00.000Z'));
    await pay(await issued(), '2026-12-31');
    const before = await reports();
    expect(before.thisMonth).toBe('2026-12');
    expect([before.income.months[0]?.month, before.customers.total]).toEqual(['2026-01', each]);
    await app.setClock(Date.parse('2026-12-31T23:00:00.000Z'));
    const after = await reports();
    expect(after.thisMonth).toBe('2027-01');
    expect(months(after)).toEqual({ '2026-12': each });
    // The year has just begun, so nobody has paid anything in it.
    expect(after.customers).toEqual({ top: [], other: null, deleted: null, total: 0 });
  });

  it('have the whole amount for a company with the small-business exemption', async () => {
    await app.setProfile(swedish, { smallBusinessExempt: true, vatNumber: null });
    await pay(await issued({ lines: [line({ vatRate: null })] }), '2027-01-13');
    await issued({ lines: [line({ vatRate: null })] });
    const { income, customers, openInvoices } = await reports();
    expect([income.total, customers.total]).toEqual([each, each]);
    // Without VAT, what's still to be paid is the same amount.
    expect(openInvoices.total).toEqual({ count: 1, amount: each });
  });
});

describe('the customers with the most income this year', () => {
  it('are ten, by what they paid, and the others together', async () => {
    const kinds = Array.from({ length: 11 }, (_, i) => i + 1);
    for (const i of kinds) {
      await earned(await customer(`Kund ${i}`), i * 100);
    }
    await earned(lindholm, 250);
    await earned(lindholm, 300); // 550 together
    const { customers } = await reports();
    expect(customers.top.map(({ name, income }) => [name, income])).toEqual([
      ['Kund 11', 110_000],
      ['Kund 10', 100_000],
      ['Kund 9', 90_000],
      ['Kund 8', 80_000],
      ['Kund 7', 70_000],
      ['Kund 6', 60_000],
      ['Lindholm Bygg AB', 55_000],
      ['Kund 5', 50_000],
      ['Kund 4', 40_000],
      ['Kund 3', 30_000],
    ]);
    const total = 715_000;
    expect(customers).toMatchObject({
      total,
      other: { income: 30_000, share: 30_000 / total },
      deleted: null,
    });
    expect(customers.top[0]?.share).toBe(110_000 / total);
    const overview = await ok<Overview>(request('GET', '/finance/overview', 'astrid'));
    expect(overview.total.income).toBe(total);
  });

  it('are this year’s only, less what they got back', async () => {
    const berg = await customer('Berg Möbler AB');
    await on('2026-12-10');
    const lastYear = await earned(berg, 5000);
    const theirs = await earned(lindholm, 5000);
    await on('2027-01-13');
    await earned(berg, 900);
    await earned(lindholm, 100);
    expect((await reports()).customers.top.map(({ income }) => income)).toEqual([90_000, 10_000]);

    // Berg got part of this year's back, and Lindholm more than they paid this year.
    await pay(await cancelled(await earned(berg, 200)), '2027-01-13');
    await pay(await cancelled(theirs), '2027-01-13');
    const { customers } = await reports();
    expect(customers).toMatchObject({
      top: [{ id: berg, income: 90_000, share: null }],
      other: { income: 10_000 - 500_000, share: null },
      total: 90_000 + 10_000 - 500_000,
    });
    expect(lastYear.paidOn).toBe('2026-12-10');
  });

  it('have the name they have now, also when they’re archived', async () => {
    await earned(lindholm, 100);
    await app.setCustomer(lindholm, { name: 'Lindholm & Döttrar AB', archivedAt: new Date(now) });
    expect((await reports()).customers.top).toMatchObject([{ name: 'Lindholm & Döttrar AB' }]);
  });

  it('never name a deleted one, whose income stays', async () => {
    const [ingrid, olof] = [
      await customer('Ingrid Ståhl', 'person'),
      await customer('Olof Palmgren', 'person'),
    ];
    await earned(ingrid, 3000);
    await earned(olof, 500);
    await earned(lindholm, 1500);
    await deleteCustomer(ingrid, 'Ingrid Ståhl');
    await deleteCustomer(olof, 'Olof Palmgren');
    const res = await request('GET', '/reports', 'astrid');
    expect(res.body).not.toMatch(/Ingrid|Ståhl|Olof|Palmgren/);
    expect(res.body).not.toContain(ingrid);
    expect(res.json<Reports>().customers).toEqual({
      top: [{ id: lindholm, name: 'Lindholm Bygg AB', income: 150_000, share: 0.3 }],
      other: null,
      deleted: { income: 350_000, share: 0.7 },
      total: 500_000,
    });
  });
});

describe('open invoices by age', () => {
  it('count from the day after the due date, and add up to the dashboard’s', async () => {
    // Due on 13 and 14 December, 12 and 13 January, and 12 February.
    await on('2026-11-13');
    await issued({ paymentTermsDays: 30 });
    await on('2026-11-14');
    await issued({ paymentTermsDays: 30 });
    await on('2026-12-13');
    await issued({ paymentTermsDays: 30 });
    await issued({ paymentTermsDays: 31 });
    await on('2027-01-13');
    await issued({ paymentTermsDays: 30 });
    // None of these is open: paid, cancelled, money to pay back, and a draft.
    await pay(await issued(), '2027-01-13');
    await cancelled(await issued());
    await cancelled(await pay(await issued(), '2027-01-13'));

    const now = await reports();
    expect(ages(now)).toEqual([
      [2, 2 * eachWithVat], // due today, and in February
      [2, 2 * eachWithVat], // since yesterday, and for 30 days
      [1, eachWithVat], // for 31 days
      [0, 0],
    ]);
    expect(now.openInvoices.total).toEqual({ count: 5, amount: 5 * eachWithVat });
    const dashboard = await ok<Dashboard>(request('GET', '/dashboard', 'astrid'));
    expect(now.openInvoices.total).toEqual(dashboard.openInvoices);
    const found = async (status: 'open' | 'overdue') =>
      (
        await ok<InvoicePage>(
          request('POST', '/invoices/search', 'astrid', {
            search: '',
            status,
            customerId: null,
            year: null,
            page: 1,
          }),
        )
      ).total;
    expect([await found('open'), await found('overdue')]).toEqual([2, 3]);

    // A day later, one more is late and another moves on.
    await on('2027-01-14');
    expect(ages(await reports()).map(([count]) => count)).toEqual([1, 2, 2, 0]);
    await on('2027-03-31');
    expect(ages(await reports()).map(([count]) => count)).toEqual([0, 0, 1, 4]);
  });
});

it('are each company’s own (TEN-1)', async () => {
  await earned(lindholm, 100);
  await issued();
  await earned(hansen, 90, 'katrin');
  await issued({ paymentTermsDays: 14 }, 'katrin');
  await issued({ paymentTermsDays: 14 }, 'katrin');
  const [ours, theirs] = [await reports('astrid'), await reports('katrin')];
  expect(ours).toMatchObject({
    income: { total: 10_000 },
    customers: { top: [{ id: lindholm }], total: 10_000 },
    openInvoices: { total: { count: 1 } },
  });
  expect(theirs).toMatchObject({
    income: { total: 9000 },
    customers: { top: [{ id: hansen }], total: 9000 },
    openInvoices: { total: { count: 2 } },
  });
  const across = await t.request('GET', `/api/c/${german}/reports`, {
    cookies: [app.session.astrid],
  });
  expect(across.statusCode).toBe(401);
});

it('are zeros for a new company', async () => {
  const { income, customers, openInvoices } = await reports();
  expect(income.months).toHaveLength(12);
  expect(income.total).toBe(0);
  expect(customers).toEqual({ top: [], other: null, deleted: null, total: 0 });
  expect(openInvoices.total).toEqual(nothing);
});
