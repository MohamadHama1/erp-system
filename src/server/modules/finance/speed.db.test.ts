// The list of expenses with 10,000 of them (SPEC-finance §16, T50), and the monthly overview with as
// many invoices next to them (T51): over the eight years they're kept,
// from 20 people, and as many in another company, so the time includes keeping them apart. The list, a
// filter, a page far back and a search answer within 300 ms, 95 times out of 100, through the real
// route, for an Owner and for an Employee. So do the form's choices. What comes back is checked
// against what was made. All made up.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { addDays } from '../../../shared/days.ts';
import {
  expenseKeptUntil,
  expensePageSize,
  expenseStatuses,
  type ExpenseBasis,
  type ExpensePage,
  type ExpenseSearch,
} from '../../../shared/finance/expense.ts';
import type { Overview } from '../../../shared/finance/overview.ts';
import { expenses, invoices } from '../../db/schema/index.ts';
import { todayAt } from '../company/today.ts';

type Row = typeof expenses.$inferInsert;
type InvoiceRow = typeof invoices.$inferInsert;

const perCompany = 10_000;
const peopleCount = 20;
const budgetMs = 300;
const runs = 20;
// Runs that all stay just within the budget take longer than Vitest's 5 s, so the budget decides.
vi.setConfig({ testTimeout: 30_000 });
const today = todayAt('SE', new Date());

let t: IdentityApp;
let made: Row[];
let madeInvoices: InvoiceRow[];
let employeeId: string;
let sessions: Record<'owner' | 'employee', string>;

/** Fills a company: three or four a day over eight years, on steps that share nothing. */
async function fill(companyId: string, people: readonly Person[]): Promise<Row[]> {
  const at = new Date();
  const person = (i: number) => people[i % people.length]?.id ?? null;
  const rows = Array.from({ length: perCompany }, (_, i): Row => {
    const spentOn = addDays(today, -Math.floor((i * 2900) / perCompany));
    // Most of them have an answer by now: one in 49 waits.
    const status = i % 49 === 0 ? 'waiting' : (expenseStatuses[i % 9 === 0 ? 3 : 1] ?? 'approved');
    const isPersons = i % 3 === 0;
    const amount = 100 + ((i * 7919) % 500_000);
    return {
      id: randomUUID(),
      companyId,
      spentOn,
      supplier: `Butik ${i % 700}`,
      description: `Påhittat inköp nummer ${i}. `.repeat(8),
      amount,
      vatRate: 2500,
      vatAmount: Math.round(amount / 5),
      paidBy: isPersons ? 'person' : 'company',
      paidByUserId: isPersons ? person(i) : null,
      status,
      reason: status === 'cancelled' ? 'Entered twice' : null,
      createdBy: person(i),
      decidedBy: status === 'waiting' ? null : person(0),
      decidedAt: status === 'waiting' ? null : at,
      repaidOn: isPersons && status === 'approved' && i % 2 === 0 ? spentOn : null,
      keepUntil: status === 'waiting' ? null : expenseKeptUntil('SE', spentOn),
      createdAt: at,
      updatedAt: at,
    };
  });
  for (let start = 0; start < rows.length; start += 1000) {
    await t.db.insert(expenses).values(rows.slice(start, start + 1000));
  }
  return rows;
}

/**
 * As many invoices over the same years. Three of four were paid, ten days after they were written. One
 * of those in 50 was cancelled, and its money has gone back.
 */
async function fillInvoices(companyId: string, by: string | null): Promise<InvoiceRow[]> {
  const at = new Date();
  const rows: InvoiceRow[] = [];
  for (let i = 0; i < perCompany; i += 1) {
    const datedOn = addDays(today, -10 - Math.floor((i * 2900) / perCompany));
    const wrong = i % 50 === 1 ? rows[i - 1] : undefined;
    const net = (wrong === undefined ? 1 : -1) * (100 + ((i * 6007) % 900_000));
    const paidOn = addDays(datedOn, 10);
    rows.push({
      id: randomUUID(),
      companyId,
      kind: wrong === undefined ? 'invoice' : 'cancellation',
      cancelsInvoiceId: wrong?.id ?? null,
      number: `F-${i}`,
      datedOn,
      supplyFrom: datedOn,
      supplyTo: datedOn,
      paidOn: wrong === undefined && (i % 4 !== 3 || i % 50 === 0) ? paidOn : null,
      repaidOn: wrong === undefined ? null : paidOn,
      paymentTermsDays: 30,
      language: 'sv',
      net,
      vat: Math.round(net / 4),
      total: net + Math.round(net / 4),
      createdBy: by,
      createdAt: at,
      updatedAt: at,
    });
  }
  for (let start = 0; start < rows.length; start += 1000) {
    await t.db.insert(invoices).values(rows.slice(start, start + 1000));
  }
  return rows;
}

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  const companies = [];
  for (const [slug, name] of [
    ['nordvik-lund', 'Nordvik & Lund AB'],
    ['bergmann-haustechnik', 'Bergmann Haustechnik GmbH'],
  ] as const) {
    const companyId = await t.addCompany(slug, name);
    const people: Person[] = [];
    for (let i = 0; i < peopleCount; i += 1) {
      const person = await t.addPerson(`Person ${i}`, `person${i}@${slug}.example`);
      await t.addMember(companyId, person.id, i === 0 ? 'owner' : 'employee');
      people.push(person);
    }
    companies.push({
      people,
      made: await fill(companyId, people),
      madeInvoices: await fillInvoices(companyId, people[0]?.id ?? null),
    });
  }
  const [first] = companies;
  const owner = first?.people[0];
  const employee = first?.people[3];
  if (first === undefined || owner === undefined || employee === undefined) {
    throw new Error('no company was made');
  }
  ({ made, madeInvoices } = first);
  employeeId = employee.id;
  sessions = {
    owner: await t.signIn('nordvik-lund', owner),
    employee: await t.signIn('nordvik-lund', employee),
  };
}, 120_000);

afterAll(async () => {
  await t.close();
});

/** The time that 95 of 100 answers stay within, over `runs` requests one after another. */
async function p95(ask: () => Promise<{ statusCode: number }>): Promise<number> {
  await ask(); // the first one also opens connections
  const times: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    const res = await ask();
    times.push(performance.now() - start);
    expect(res.statusCode).toBe(200);
  }
  times.sort((a, b) => a - b);
  return times[Math.ceil(runs * 0.95) - 1] ?? Infinity;
}

const isTheirs = (row: Row) => row.createdBy === employeeId || row.paidByUserId === employeeId;

describe.each(['owner', 'employee'] as const)('the expenses for an %s', (role) => {
  const month = addDays(today, -400).slice(0, 7);

  it.each<[string, Partial<ExpenseSearch>, (row: Row) => boolean]>([
    ['all of them', {}, () => true],
    ['the ninth page', { page: 9 }, () => true],
    ['what waits', { status: 'waiting' }, (row) => row.status === 'waiting'],
    [
      'what is to be paid back',
      { status: 'to-pay-back' },
      (row) => row.status === 'approved' && row.paidBy === 'person' && row.repaidOn === null,
    ],
    ['one month', { month }, (row) => row.spentOn.startsWith(month)],
    // It's in the text of one, and in none of the names.
    [
      'a search through every text',
      { search: 'nummer 4003.' },
      (row) => row.description.includes('nummer 4003.'),
    ],
    ['a search for a shop', { search: 'butik 63' }, (row) => /^Butik 63/.test(row.supplier)],
  ])('%s within 300 ms (p95)', async (name, asked, matches) => {
    const ask = () =>
      t.request('POST', '/api/c/nordvik-lund/expenses/search', {
        cookies: [sessions[role]],
        payload: { search: '', status: null, month: null, person: null, page: 1, ...asked },
      });
    const found = (await ask()).json<ExpensePage>();
    const expected = made.filter((row) => matches(row) && (role === 'owner' || isTheirs(row)));
    expect(expected.length).toBeGreaterThan(0);
    expect(found.total).toBe(expected.length);
    expect(found.sum).toBe(expected.reduce((sum, row) => sum + row.amount, 0));
    const before = ((asked.page ?? 1) - 1) * expensePageSize;
    expect(found.items).toHaveLength(Math.min(expensePageSize, expected.length - before));

    const time = await p95(ask);
    expect(time, `${name}: ${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });

  it('the form’s choices within 300 ms (p95)', async () => {
    const ask = () =>
      t.request('GET', '/api/c/nordvik-lund/expenses/basis', { cookies: [sessions[role]] });
    const { people } = (await ask()).json<ExpenseBasis>();
    expect(people).toHaveLength(role === 'owner' ? peopleCount : 1);
    const time = await p95(ask);
    expect(time, `${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });
});

describe('the monthly overview', () => {
  const thisYear = Number(today.slice(0, 4));

  it.each([
    ['this year', ''],
    ['three years ago', `?year=${thisYear - 3}`],
  ])('of %s within 300 ms (p95)', async (name, query) => {
    const ask = () =>
      t.request('GET', `/api/c/nordvik-lund/finance/overview${query}`, {
        cookies: [sessions.owner],
      });
    const { year, months, total, waiting } = (await ask()).json<Overview>();
    const inIt = (day: string | null | undefined) => day?.startsWith(`${year}-`) === true;
    const add = (amounts: (number | null | undefined)[]) =>
      amounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0);
    const income = add(
      madeInvoices.filter((row) => inIt(row.paidOn) || inIt(row.repaidOn)).map(({ net }) => net),
    );
    const theirs = made.filter((row) => inIt(row.spentOn));
    const spent = add(
      theirs
        .filter(({ status }) => status === 'approved')
        .map(({ amount, vatAmount }) => amount - (vatAmount ?? 0)),
    );
    expect(income).toBeGreaterThan(0);
    expect(total).toEqual({ income, expenses: spent, profit: income - spent });
    expect(waiting).toBe(theirs.filter(({ status }) => status === 'waiting').length);
    expect(months).toHaveLength(year === thisYear ? Number(today.slice(5, 7)) : 12);

    const time = await p95(ask);
    expect(time, `${name}: ${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });
});
