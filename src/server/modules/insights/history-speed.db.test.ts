// A customer's history among 10,000 customers, 10,000 invoices and 20,000 appointments (SPEC-insights
// §13, T55), and as many in another company, so the time includes keeping them apart. One customer has
// 1,000 entries: 250 quotes, invoices, appointments and notes each. The first page and one in the middle
// answer within 300 ms, 95 times out of 100, and every page together is checked against what was made.
// All made up.
import { randomUUID } from 'node:crypto';
import type { MySqlTable } from 'drizzle-orm/mysql-core';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createIdentityApp, type IdentityApp } from '../../../../tests/setup/identity-app.ts';
import { dayIn } from '../../../shared/days.ts';
import type { CustomerHistory } from '../../../shared/insights/history.ts';
import {
  appointmentPeople,
  appointments,
  customerNotes,
  customers,
  invoices,
  quotes,
} from '../../db/schema/index.ts';

const perCompany = { customers: 10_000, documents: 10_000, appointments: 20_000 };
/** The busy customer's, of each kind. */
const busyWith = 250;
const budgetMs = 300;
const runs = 20;
// Runs that all stay just within the budget take longer than Vitest's 5 s, so the budget decides.
vi.setConfig({ testTimeout: 30_000 });
const now = Date.parse('2027-12-15T09:00:00.000Z');
const hour = 3_600_000;

let t: IdentityApp;
let busy: string;
let made: { id: string; key: string }[];
let owner: string;

async function insert<T extends MySqlTable>(table: T, rows: T['$inferInsert'][]): Promise<void> {
  for (let start = 0; start < rows.length; start += 1000) {
    await t.db.insert(table).values(rows.slice(start, start + 1000));
  }
}

/** Fills a company, and gives the first of its customers 1,000 entries over 250 days. */
async function fill(companyId: string, userId: string) {
  const stamps = { createdAt: new Date(now), updatedAt: new Date(now) };
  const people = Array.from({ length: perCompany.customers }, (_, i) => ({
    id: randomUUID(),
    companyId,
    kind: 'company' as const,
    name: `Kund ${i} AB`,
    country: 'SE' as const,
    ...stamps,
  }));
  const customerId = people[0]?.id ?? '';
  const entries: { id: string; key: string }[] = [];
  /** Whose it is, and when: the busy customer's come first, a day apart. */
  const place = (i: number, step: number) => ({
    customerId: i < busyWith ? customerId : (people[1 + (i % (people.length - 1))]?.id ?? ''),
    at: new Date(now - (i < busyWith ? i * 24 + step : (i % 8000) + step) * hour),
  });
  const keep = (i: number, id: string, timed: boolean, at: Date) => {
    const day = dayIn('Europe/Stockholm', at);
    if (i < busyWith) {
      entries.push({ id, key: [day, timed ? 1 : 0, at.getTime(), id].join('|') });
    }
    return day;
  };
  const amounts = { language: 'sv' as const, net: 1000, vat: 250, total: 1250 };

  const quoteRows = Array.from(
    { length: perCompany.documents },
    (_, i): typeof quotes.$inferInsert => {
      const [id, { customerId: whose, at }] = [randomUUID(), place(i, 1)];
      const datedOn = keep(i, id, false, at);
      return {
        id,
        companyId,
        customerId: whose,
        number: `O-${i}`,
        status: 'sent',
        datedOn,
        validUntil: datedOn,
        ...amounts,
        createdAt: at,
        updatedAt: at,
      };
    },
  );
  const invoiceRows = Array.from(
    { length: perCompany.documents },
    (_, i): typeof invoices.$inferInsert => {
      const [id, { customerId: whose, at }] = [randomUUID(), place(i, 2)];
      const datedOn = keep(i, id, false, at);
      return {
        id,
        companyId,
        kind: 'invoice',
        customerId: whose,
        number: `F-${i}`,
        datedOn,
        supplyFrom: datedOn,
        supplyTo: datedOn,
        dueOn: datedOn,
        paymentTermsDays: 0,
        ...amounts,
        createdAt: at,
        updatedAt: at,
      };
    },
  );
  const appointmentRows = Array.from(
    { length: perCompany.appointments },
    (_, i): typeof appointments.$inferInsert => {
      const [id, { customerId: whose, at }] = [randomUUID(), place(i, 3)];
      keep(i, id, true, at);
      return {
        id,
        companyId,
        customerId: whose,
        title: `Visit ${i}`,
        startsAt: at,
        endsAt: new Date(at.getTime() + hour),
        createdBy: userId,
        updatedBy: userId,
        ...stamps,
      };
    },
  );
  const noteRows = Array.from(
    { length: perCompany.documents },
    (_, i): typeof customerNotes.$inferInsert => {
      const [id, { customerId: whose, at }] = [randomUUID(), place(i, 4)];
      keep(i, id, true, at);
      return {
        id,
        companyId,
        customerId: whose,
        authorUserId: userId,
        body: `Made up, number ${i}. `.repeat(20),
        createdAt: at,
      };
    },
  );
  await insert(customers, people);
  await insert(quotes, quoteRows);
  await insert(invoices, invoiceRows);
  await insert(appointments, appointmentRows);
  await insert(
    appointmentPeople,
    appointmentRows.map(({ id }) => ({ id: randomUUID(), companyId, appointmentId: id, userId })),
  );
  await insert(customerNotes, noteRows);
  return { customerId, entries: entries.sort((a, b) => (a.key < b.key ? 1 : -1)) };
}

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  await t.clockTo(now);
  for (const slug of ['nordvik-lund', 'bergmann-haustechnik']) {
    const companyId = await t.addCompany(slug, slug);
    const person = await t.addPerson('Astrid Lindqvist', `astrid@${slug}.example`);
    await t.addMember(companyId, person.id, 'owner');
    const filled = await fill(companyId, person.id);
    if (slug !== 'nordvik-lund') continue;
    busy = filled.customerId;
    made = filled.entries;
    owner = await t.signIn(slug, person);
  }
}, 180_000);
afterAll(() => t.close());

const ask = async (before: string | null = null): Promise<CustomerHistory> => {
  const query = before === null ? '' : `?before=${before}`;
  const res = await t.request('GET', `/api/c/nordvik-lund/customers/${busy}/history${query}`, {
    cookies: [owner],
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};

it('answers within 300 ms (p95) for a customer with 1,000 entries, on any page', async () => {
  const pages = [await ask()];
  for (let next = pages[0]?.next ?? null; next !== null; next = pages.at(-1)?.next ?? null) {
    pages.push(await ask(next));
  }
  expect(pages).toHaveLength(50);
  expect(pages.flatMap(({ entries }) => entries.map(({ id }) => id))).toEqual(
    made.map(({ id }) => id),
  );

  const middle = pages[24]?.next ?? null;
  for (const [page, before] of [
    ['the first', null],
    ['one in the middle', middle],
  ] as const) {
    const times: number[] = [];
    for (let run = 0; run < runs; run += 1) {
      const start = performance.now();
      await ask(before);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const time = times[Math.ceil(runs * 0.95) - 1] ?? Infinity;
    expect(time, `${page}: ${Math.round(time)} ms`).toBeLessThan(budgetMs);
  }
});
