// The reports with 10,000 customers and 10,000 invoices (SPEC-insights §13, T54), and as many in another
// company, so the time includes keeping them apart. All of them are from the last twelve months and
// each has a customer of its own, which is the most there is to add up. The route answers within 300 ms,
// 95 times out of 100, and what comes back is checked against what was made. All made up.
import { randomUUID } from 'node:crypto';
import type { MySqlTable } from 'drizzle-orm/mysql-core';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createIdentityApp, type IdentityApp } from '../../../../tests/setup/identity-app.ts';
import { addDays } from '../../../shared/days.ts';
import type { Reports } from '../../../shared/insights/reports.ts';
import { customers, invoices } from '../../db/schema/index.ts';

const perCompany = 10_000;
const budgetMs = 300;
const runs = 20;
// Runs that all stay just within the budget take longer than Vitest's 5 s, so the budget decides.
vi.setConfig({ testTimeout: 30_000 });
const now = Date.parse('2027-12-15T09:00:00.000Z');
const today = '2027-12-15';

type InvoiceRow = typeof invoices.$inferInsert;

let t: IdentityApp;
let made: InvoiceRow[];
let owner: string;

async function insert<T extends MySqlTable>(table: T, rows: T['$inferInsert'][]): Promise<void> {
  for (let start = 0; start < rows.length; start += 1000) {
    await t.db.insert(table).values(rows.slice(start, start + 1000));
  }
}

async function fill(companyId: string): Promise<InvoiceRow[]> {
  const stamps = { createdAt: new Date(now), updatedAt: new Date(now) };
  const people = Array.from({ length: perCompany }, (_, i) => ({
    id: randomUUID(),
    companyId,
    kind: 'company' as const,
    name: `Kund ${i} AB`,
    country: 'SE' as const,
    ...stamps,
  }));
  // Three of four are paid ten days later. One in fifty belongs to a customer who was deleted.
  const rows = people.map(({ id }, i): InvoiceRow => {
    const datedOn = addDays(today, -Math.floor((i * 340) / perCompany));
    const net = 100 + ((i * 6007) % 900_000);
    const paidOn = addDays(datedOn, 10);
    return {
      id: randomUUID(),
      companyId,
      kind: 'invoice',
      customerId: i % 50 === 0 ? null : id,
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
  await insert(customers, people);
  await insert(invoices, rows);
  return rows;
}

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  await t.clockTo(now);
  for (const slug of ['nordvik-lund', 'bergmann-haustechnik']) {
    const companyId = await t.addCompany(slug, slug);
    const person = await t.addPerson('Astrid Lindqvist', `astrid@${slug}.example`);
    await t.addMember(companyId, person.id, 'owner');
    const rows = await fill(companyId);
    if (slug !== 'nordvik-lund') continue;
    made = rows;
    owner = await t.signIn(slug, person);
  }
}, 120_000);
afterAll(() => t.close());

it('answers within 300 ms (p95) with 10,000 customers who each paid this year', async () => {
  const ask = () => t.request('GET', '/api/c/nordvik-lund/reports', { cookies: [owner] });
  const { income, customers: ranked, openInvoices } = (await ask()).json<Reports>();

  const sumOf = (rows: InvoiceRow[], key: 'net' | 'total') =>
    rows.reduce((sum, row) => sum + (row[key] ?? 0), 0);
  const paid = made.filter(({ paidOn }) => paidOn !== null);
  const open = made.filter(({ paidOn }) => paidOn === null);
  const thisYear = paid.filter(({ paidOn }) => (paidOn ?? '') >= '2027-01-01');
  const named = thisYear.filter(({ customerId }) => customerId !== null);
  const most = named.map(({ net }) => net ?? 0).sort((a, b) => b - a);
  expect(named.length).toBeGreaterThan(6000);
  expect(income.total).toBe(sumOf(paid, 'net'));
  expect(ranked.total).toBe(sumOf(thisYear, 'net'));
  expect(ranked.top.map((one) => one.income)).toEqual(most.slice(0, 10));
  expect(ranked.other?.income).toBe(most.slice(10).reduce((sum, net) => sum + net, 0));
  expect(ranked.deleted?.income).toBe(ranked.total - sumOf(named, 'net'));
  expect(openInvoices.total).toEqual({ count: open.length, amount: sumOf(open, 'total') });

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
