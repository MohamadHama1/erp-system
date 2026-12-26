// The monthly overview against the test database (SPEC-finance §8, §15, §16, T51): figures worked out by
// hand, from invoices and expenses made through the app's own routes. Income counts on the day it was
// paid and goes down on the day it was paid back; expenses count once they're approved; both without
// VAT. Also New Year, midnight at the company, the small-business exemption, and who may see it
// (ADM-1). The cross-company half is tests/tenancy.db.test.ts too. Everyone here is made up.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { IdentityApp } from '../../../../tests/setup/identity-app.ts';
import {
  createSalesApp,
  line,
  refusal,
  type SalesApp,
  type Who,
} from '../../../../tests/setup/sales-app.ts';
import type { Expense, ExpenseInput } from '../../../shared/finance/expense.ts';
import type { Overview } from '../../../shared/finance/overview.ts';
import type { Invoice, InvoiceInput, InvoiceReview } from '../../../shared/sales/invoice.ts';
import { expenses, notifications, sessions } from '../../db/schema/index.ts';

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
/** Moves the clock to 10 in the morning of a day, in UTC. */
const on = (day: string) => app.setClock(Date.parse(`${day}T10:00:00.000Z`));

/** An invoice that has gone out: 7.5 hours at 850 kr, so 6,375 kr and 1,593.75 kr VAT. */
async function issued(over: Partial<InvoiceInput> = {}, who: Who = 'johan'): Promise<Invoice> {
  const day = new Date(t.clock.now).toISOString().slice(0, 10);
  const { id, updatedAt } = await ok<Invoice>(
    request('POST', '/invoices', who, {
      customerId: lindholm,
      lines: [line()],
      supplyFrom: day,
      supplyTo: day,
      paymentTermsDays: 30,
      reference: null,
      text: null,
      language: 'sv',
      ...over,
    }),
  );
  const { printed, confirm } = await ok<InvoiceReview>(
    request('GET', `/invoices/${id}/review`, who),
  );
  const seen = { updatedAt, printed, confirmed: confirm };
  return ok(request('POST', `/invoices/${id}/issue`, who, seen));
}
const pay = ({ id, updatedAt }: Invoice, paidOn: string | null, who: Who = 'johan') =>
  ok<Invoice>(request('POST', `/invoices/${id}/payment`, who, { paidOn, updatedAt }));
/** Its cancellation invoice. */
async function cancelled({ id, updatedAt }: Invoice): Promise<Invoice> {
  await t.db.update(sessions).set({ reauthenticatedAt: new Date(t.clock.now) });
  return ok(request('POST', `/invoices/${id}/cancel`, 'astrid', { updatedAt }));
}

/** An expense of 1,250 kr with 250 kr VAT in it. An Owner's is approved at once. */
const spent = (spentOn: string, change: Partial<ExpenseInput> = {}, who: Who = 'astrid') =>
  ok<Expense>(
    request('POST', '/expenses', who, {
      spentOn,
      supplier: 'Bygghuset i Lund',
      amount: 125_000,
      vatRate: 'standard',
      description: 'Skruv och beslag',
      paidBy: null,
      receiptFrom: null,
      ...change,
    }),
  );
const decide = ({ id, updatedAt }: Expense, how: 'reject' | 'cancel' | 'approve') =>
  ok<Expense>(
    request('POST', `/expenses/${id}/${how}`, 'astrid', {
      updatedAt,
      ...(how === 'approve' ? {} : { reason: 'Fel' }),
    }),
  );

const overview = (year?: number, who: Who = 'astrid') =>
  ok<Overview>(
    request('GET', `/finance/overview${year === undefined ? '' : `?year=${year}`}`, who),
  );
/** The months that aren't all zeros, as [income, expenses, profit]. */
const figures = ({ months }: Overview) =>
  Object.fromEntries(
    months
      .filter((month) => month.income !== 0 || month.expenses !== 0)
      .map((month) => [month.month, [month.income, month.expenses, month.profit]]),
  );

beforeAll(async () => {
  app = await createSalesApp();
  ({ t } = app);
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.delete(expenses);
  ({ lindholm, hansen } = await app.startOver());
  await t.db.delete(notifications);
});

describe('who sees it (ADM-1)', () => {
  it('is Owners and Managers. An Employee is refused, and that’s in the security log', async () => {
    await spent('2027-01-04');
    for (const who of ['astrid', 'johan'] as const) {
      expect((await overview(undefined, who)).total.expenses, who).toBe(100_000);
    }
    const denied = await t.storedDuring('access_denied', async () => {
      const res = await request('GET', '/finance/overview', 'layla');
      expect(refusal(res)).toEqual([403, 'FORBIDDEN']);
      expect(res.body).not.toContain('100000');
    });
    expect(denied.map(({ userId }) => userId)).toEqual([app.people.layla.id]);
  });

  it('is never kept by a browser or anything in between', async () => {
    const res = await request('GET', '/finance/overview', 'astrid');
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('income (§8)', () => {
  it('is what was paid, without VAT, in the month it was paid', async () => {
    await on('2026-11-10');
    const first = await issued();
    const second = await issued({
      lines: [line(), line({ quantity: 1000, unitPrice: 40_000, vatRate: 'reduced-low' })],
    });
    await on('2027-01-13');
    await pay(first, '2026-12-31');
    await pay(second, '2027-01-01');

    expect(figures(await overview(2026))).toEqual({ '2026-12': [637_500, 0, 637_500] });
    const now = await overview();
    expect(figures(now)).toEqual({ '2027-01': [677_500, 0, 677_500] });
    expect(now).toMatchObject({ year: 2027, thisMonth: '2027-01', years: [2027, 2026] });
  });

  it('leaves out drafts and what isn’t paid, and a payment that was undone', async () => {
    await issued();
    const paid = await pay(await issued(), '2027-01-13');
    expect((await overview()).total.income).toBe(637_500);
    await pay(paid, null);
    expect((await overview()).total).toEqual({ income: 0, expenses: 0, profit: 0 });
  });

  it('counts a cancelled one that was paid in its month, and what went back in its own', async () => {
    await on('2026-11-10');
    const paid = await pay(await issued(), '2026-11-10');
    const neverPaid = await issued();
    await on('2026-12-15');
    const cancellation = await cancelled(paid);
    await cancelled(neverPaid);
    // Until the money has gone back, it's still there.
    await on('2027-01-13');
    expect(figures(await overview(2026))).toEqual({ '2026-11': [637_500, 0, 637_500] });
    expect(figures(await overview())).toEqual({});

    await pay(cancellation, '2027-01-08');
    expect(figures(await overview(2026))).toEqual({ '2026-11': [637_500, 0, 637_500] });
    const later = await overview();
    expect(figures(later)).toEqual({ '2027-01': [-637_500, 0, -637_500] });
    expect(later.total).toEqual({ income: -637_500, expenses: 0, profit: -637_500 });
  });
});

describe('expenses (§8)', () => {
  it('are the approved ones, by the day they were paid, without the VAT that’s deducted', async () => {
    await spent('2026-12-31');
    await spent('2027-01-01', { amount: 9_999 });
    await spent('2027-01-02', { amount: 50_000, vatRate: null });
    // 9,999 öre at 25% holds 2,000 öre of VAT.
    expect(figures(await overview(2026))).toEqual({ '2026-12': [0, 100_000, -100_000] });
    expect(figures(await overview())).toEqual({ '2027-01': [0, 57_999, -57_999] });
  });

  it('leave out what’s cancelled, rejected or waits, and say how many of the year wait', async () => {
    await decide(await spent('2027-01-03'), 'cancel');
    await decide(await spent('2027-01-04', {}, 'layla'), 'reject');
    const waiting = await spent('2027-01-05', {}, 'layla');
    await spent('2026-12-30', {}, 'layla');
    expect(await overview()).toMatchObject({ total: { expenses: 0 }, waiting: 1 });
    expect(await overview(2026)).toMatchObject({ total: { expenses: 0 }, waiting: 1 });
    // Money for something that waits or was cancelled is no reason to offer a year.
    expect((await overview()).years).toEqual([2027]);

    await decide(waiting, 'approve');
    expect(await overview()).toMatchObject({ total: { expenses: 100_000 }, waiting: 0 });
  });

  it('count in full for a company with the small-business exemption', async () => {
    await app.setProfile('nordvik-lund', { smallBusinessExempt: true, vatNumber: null });
    await spent('2027-01-05', { vatRate: null });
    await pay(await issued(), '2027-01-13');
    expect((await overview()).total).toEqual({
      income: 637_500,
      expenses: 125_000,
      profit: 512_500,
    });
  });
});

describe('the year', () => {
  it('is the company’s own: at midnight in Stockholm a new one starts', async () => {
    await app.setClock(Date.parse('2026-12-31T22:59:00.000Z'));
    expect(await overview()).toMatchObject({ year: 2026, thisMonth: '2026-12' });
    await app.setClock(Date.parse('2026-12-31T23:00:00.000Z'));
    const next = await overview();
    expect(next).toMatchObject({ year: 2027, thisMonth: '2027-01', years: [2027] });
    expect(next.months.map(({ month }) => month)).toEqual(['2027-01']);
  });

  it('can be one without figures or one to come, and nothing that isn’t a year', async () => {
    await spent('2027-01-05');
    const zeros = { income: 0, expenses: 0, profit: 0 };
    const [before, after] = [await overview(2019), await overview(2030)];
    expect(before).toMatchObject({ total: zeros, years: [2027] });
    expect(before.months).toHaveLength(12);
    expect(after).toMatchObject({ total: zeros, months: [] });
    for (const wrong of ['year=27', 'year=1999', 'year=2027x', 'year=2027&all=1']) {
      const res = await request('GET', `/finance/overview?${wrong}`, 'astrid');
      expect(res.statusCode, wrong).toBe(422);
    }
  });
});

it('is each company’s own, in its own currency (TEN-1)', async () => {
  const theirs = await issued(
    { customerId: hansen, language: 'de', lines: [line({ unitPrice: 9_000 })] },
    'katrin',
  );
  await pay(theirs, '2027-01-13', 'katrin');
  await spent('2027-01-12', { amount: 11_900 }, 'katrin');
  await spent('2027-01-12');
  expect((await overview(undefined, 'katrin')).total).toEqual({
    income: 67_500,
    expenses: 10_000,
    profit: 57_500,
  });
  expect((await overview()).total).toEqual({ income: 0, expenses: 100_000, profit: -100_000 });
});
