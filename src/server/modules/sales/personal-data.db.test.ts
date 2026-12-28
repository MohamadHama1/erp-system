// Quotes in exports and deletions, against the test database (SPEC-sales §11, §12, SPEC-privacy §5 to
// §7, T42): what the company's, a customer's and a person's file hold, that an accepted quote
// outlives its customer unchanged, and what the Owner is told before that. The demo quotes and
// invoices (T43) are tested here too: they're written by the app's own rules. Everyone here is made up.
import { asc, eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { unzip } from '../../../../tests/fixtures/unzip.ts';
import { emptyCustomer, type CustomerInput } from '../../../shared/customers/customer.ts';
import { shownInvoiceStatus, shownInvoiceStatuses } from '../../../shared/sales/invoice.ts';
import type { LineInput } from '../../../shared/sales/lines.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import {
  shownQuoteStatuses,
  shownStatus,
  type Quote,
  type QuoteInput,
} from '../../../shared/sales/quote.ts';
import {
  customers,
  documentCounters,
  invoiceLines,
  invoices,
  quoteLines,
  quotes,
} from '../../db/schema/index.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { demoDetails, seedDemoDetails } from '../company/seed.ts';
import { todayAt } from '../company/today.ts';
import { seedDemoCustomers } from '../customers/seed.ts';
import { companyTransaction } from '../identity/company-record.ts';
import { contactsInCompany } from '../identity/members.ts';
import { forCompany } from '../identity/scope.ts';
import { demoCompanies } from '../identity/seed.ts';
import { stateOf } from './invoices.ts';
import { demoInvoices, seedDemoInvoices } from './seed-invoices.ts';
import { demoQuotes, seedDemoQuotes } from './seed.ts';

const workspace = 'nordvik-lund';
const api = `/api/c/${workspace}`;

type Who = 'astrid' | 'johan' | 'layla';
let t: IdentityApp;
let companyId: string;
let owner: string;
let johan: string;
const people = {} as Record<Who, Person>;
const memberId = {} as Record<Who, string>;

beforeAll(async () => {
  t = await createIdentityApp();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  companyId = await t.addCompany(workspace, 'Nordvik & Lund AB');
  for (const [key, name, role] of [
    ['astrid', 'Astrid Lindqvist', 'owner'],
    ['johan', 'Johan Ek', 'manager'],
    ['layla', 'Layla Haddad', 'employee'],
  ] as const) {
    people[key] = await t.addPerson(name, `${key}@nordvik-lund.example`);
    memberId[key] = await t.addMember(companyId, people[key].id, role);
  }
  await seedDemoDetails(companyId, companyTransaction(t.db), cipher(), workspace);
  johan = await t.signIn(workspace, people.johan);
  owner = await t.signIn(workspace, people.astrid);
  await t.reauthenticate(workspace, owner, people.astrid);
});

const cipher = () => createFieldCipher(t.config.dataKey);
const post = (path: string, payload: object | undefined, session = owner) =>
  t.request('POST', `${api}${path}`, {
    cookies: [session],
    ...(payload === undefined ? {} : { payload }),
  });
const get = (path: string) => t.request('GET', `${api}${path}`, { cookies: [owner] });

async function addCustomer(over: Partial<CustomerInput>): Promise<string> {
  const res = await post('/customers', {
    ...emptyCustomer('SE'),
    street: 'Exempelgatan 4',
    postalCode: '211 19',
    city: 'Malmö',
    ...over,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string }>().id;
}

const line = (over: Partial<LineInput> = {}): LineInput => ({
  description: 'Runt bord, ek',
  quantity: 2500,
  unit: 'piece',
  unitPrice: 100_000,
  vatRate: 'standard',
  exemptReason: null,
  ...over,
});

/** A draft, a second after the last one, valid for a month. */
async function draft(customerId: string | null, over: Partial<QuoteInput> = {}, by = owner) {
  t.clock.now += 1000;
  const month = new Date(t.clock.now + 30 * 24 * 60 * 60_000).toISOString().slice(0, 10);
  const details: QuoteInput = {
    customerId,
    lines: [line()],
    validUntil: month,
    reference: null,
    text: null,
    language: 'sv',
    ...over,
  };
  const res = await post('/quotes', details, by);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Quote>();
}
async function send(quote: Quote, by = owner): Promise<Quote> {
  const { updatedAt, totals } = quote;
  const res = await post(`/quotes/${quote.id}/send`, { updatedAt, total: totals?.total }, by);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Quote>();
}
async function answer(quote: Quote, to: 'accepted' | 'rejected'): Promise<Quote> {
  const res = await post(`/quotes/${quote.id}/answer`, { from: 'sent', to });
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Quote>();
}

async function exportOf(payload: object): Promise<LightMyRequestResponse> {
  const res = await post('/privacy/export', { language: 'sv', ...payload });
  expect(res.statusCode).toBe(200);
  return res;
}
const fileOf = (res: LightMyRequestResponse, name: string) =>
  unzip(res.rawPayload).get(name)?.data.toString('utf8') ?? '';
const everythingIn = (res: LightMyRequestResponse) =>
  [...unzip(res.rawPayload).values()].map(({ data }) => data.toString('utf8')).join('\n');
const rowOf = async (id: string) => (await t.db.select().from(quotes).where(eq(quotes.id, id)))[0];

describe('the company’s export', () => {
  it('has every quote, its lines and what it printed, decrypted, and the last number', async () => {
    const customerId = await addCustomer({ kind: 'company', name: 'Kafé Måsen' });
    const accepted = await answer(
      await send(
        await draft(
          customerId,
          { reference: '=1+1', lines: [line(), line({ description: 'Rabatt', unitPrice: -5000 })] },
          johan,
        ),
      ),
      'accepted',
    );
    const open = await draft(null, { lines: [], validUntil: null, text: 'Ring först.' });
    const stored = await rowOf(accepted.id);

    const res = await exportOf({ scope: 'company' });
    const printed = {
      name: 'Nordvik & Lund AB',
      taxNumber: '559123-4561',
      vatNumber: 'SE559123456101',
    };
    const file = JSON.parse(fileOf(res, 'sales/quotes.json')) as Record<string, unknown[]>;
    expect(file).toMatchObject({
      quotes: [
        {
          id: accepted.id,
          number: accepted.number,
          status: 'accepted',
          customerId,
          datedOn: accepted.sentOn,
          validUntil: accepted.validUntil,
          answeredOn: accepted.answeredOn,
          keepUntil: stored?.keepUntil,
          reference: '=1+1',
          language: 'sv',
          seller: printed,
          buyer: { name: 'Kafé Måsen', street: 'Exempelgatan 4', city: 'Malmö', country: 'SE' },
          smallBusinessExempt: false,
          net: 237_500,
          vat: 59_375,
          total: 296_875,
          createdByMemberId: people.johan.id,
          sentByMemberId: people.astrid.id,
          lines: [
            { description: 'Runt bord, ek', quantity: 2500, basisPoints: 2500, net: 250_000 },
            { description: 'Rabatt', unitPrice: -5000, net: -12_500 },
          ],
        },
        {
          id: open.id,
          number: null,
          status: 'draft',
          customerId: null,
          text: 'Ring först.',
          seller: null,
          buyer: null,
          total: null,
          sentByMemberId: null,
          lines: [],
        },
      ],
      counters: [{ kind: 'quote', year: Number(accepted.sentOn?.slice(0, 4)), last: 1 }],
    });
    const rows = fileOf(res, 'sales/quotes.csv').split('\r\n');
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatch(/^\uFEFFid,number,status,/);
    expect(rows[1]).toContain(`${accepted.id},${accepted.number},accepted,${customerId}`);
    // The reference would run as a formula in a spreadsheet, so it's defused.
    expect(rows[1]).toContain(`,'=1+1,`);
    expect(rows[1]).toContain('559123-4561');
    expect(fileOf(res, 'sales/quote-lines.csv')).toBe(
      '\uFEFFquote_id,position,description,quantity,unit,unit_price,vat_rate,exempt_reason,basis_points,net\r\n' +
        `${accepted.id},0,"Runt bord, ek",2500,piece,100000,standard,,2500,250000\r\n` +
        `${accepted.id},1,Rabatt,2500,piece,-5000,standard,,2500,-12500\r\n`,
    );
  });
});

describe('a customer’s export', () => {
  it('has their quotes and nobody else’s, without the staff', async () => {
    const theirs = await addCustomer({ name: 'Ingrid Ståhl' });
    const others = await addCustomer({ name: 'Omar Haddadi' });
    const sent = await send(await draft(theirs, { text: 'Tack för idag.' }, johan), johan);
    const open = await draft(theirs, { reference: 'Hyllan' });
    await send(await draft(others, { text: 'Bara för Omar.' }));

    const res = await exportOf({ scope: 'customer', customerId: theirs });
    const { quotes: found } = JSON.parse(fileOf(res, 'sales/quotes.json')) as {
      quotes: Record<string, unknown>[];
    };
    expect(found).toMatchObject([
      {
        id: sent.id,
        number: sent.number,
        status: 'sent',
        text: 'Tack för idag.',
        buyer: { name: 'Ingrid Ståhl' },
        total: 312_500,
        lines: [{ description: 'Runt bord, ek', net: 250_000 }],
      },
      { id: open.id, number: null, status: 'draft', reference: 'Hyllan' },
    ]);
    const all = everythingIn(res);
    for (const other of ['Omar', people.johan.id, 'Johan Ek', memberId.johan]) {
      expect(all).not.toContain(other);
    }
  });

  it('says so when they have none', async () => {
    const customerId = await addCustomer({ name: 'Ingrid Ståhl' });
    const res = await exportOf({ scope: 'customer', customerId });
    expect(JSON.parse(fileOf(res, 'sales/quotes.json'))).toEqual({ quotes: [] });
  });
});

describe('a person’s export', () => {
  it('says which quotes they created and sent, by number and date, not what’s in them', async () => {
    const customerId = await addCustomer({ name: 'Ingrid Ståhl' });
    const both = await send(await draft(customerId, { text: 'Hemligt.' }, johan), johan);
    const created = await draft(customerId, {}, johan);
    const sent = await send(await draft(customerId), johan);
    await send(await draft(customerId));
    const res = await exportOf({ scope: 'member', memberId: memberId.johan });
    expect(fileOf(res, 'sales/quotes-worked-on.csv')).toBe(
      '\uFEFFnumber,status,dated_on,created,sent,created_at\r\n' +
        `${both.number},sent,${both.sentOn},true,true,${both.createdAt}\r\n` +
        `,draft,${both.sentOn},true,false,${created.createdAt}\r\n` +
        `${sent.number},sent,${sent.sentOn},false,true,${sent.createdAt}\r\n`,
    );
    const all = everythingIn(res);
    for (const text of ['Ingrid', 'Hemligt', 'Runt bord']) expect(all).not.toContain(text);
  });
});

describe('deleting a customer', () => {
  it('keeps the accepted quotes as they were, and says until when, and deletes the rest', async () => {
    const customerId = await addCustomer({ name: 'Ingrid Ståhl' });
    const accepted = await answer(await send(await draft(customerId)), 'accepted');
    const rejected = await answer(await send(await draft(customerId)), 'rejected');
    const waiting = await send(await draft(customerId));
    const open = await draft(customerId);
    const other = await send(await draft(await addCustomer({ name: 'Omar Haddadi' })));
    const before = await rowOf(accepted.id);
    const year = Number(accepted.answeredOn?.slice(0, 4));

    const shown = (await get(`/privacy/customers/${customerId}/erasure`)).json<{
      outcomes: unknown[];
    }>();
    const outcomes = [
      { table: 'quotes', action: 'deleted', rows: 3 },
      {
        table: 'quotes',
        action: 'kept',
        rows: 1,
        // Eight years after the year it was accepted in (§11).
        until: `${year + 8}-12-31`,
        why: 'accepted-quotes',
      },
    ];
    expect(shown.outcomes).toEqual(expect.arrayContaining(outcomes));

    const res = await post(`/privacy/customers/${customerId}/erase`, { name: 'Ingrid Ståhl' });
    expect(res.statusCode, res.body).toBe(200);
    // Not a letter of it changed: only the link is gone.
    expect(await rowOf(accepted.id)).toEqual({ ...before, customerId: null });
    expect((await get(`/quotes/${accepted.id}`)).json()).toEqual({ ...accepted, customer: null });
    for (const gone of [rejected, waiting, open]) {
      expect((await get(`/quotes/${gone.id}`)).statusCode).toBe(404);
    }
    expect((await get(`/quotes/${other.id}`)).json()).toEqual(other);
    const lines = await t.db.select().from(quoteLines);
    expect(new Set(lines.map((one) => one.quoteId))).toEqual(new Set([accepted.id, other.id]));
    // The numbers go on from where they were: none is given twice.
    const next = await send(await draft(await addCustomer({ name: 'Maja Zetterlund' })));
    expect(next.number).toBe(`O-${next.sentOn?.slice(0, 4)}-0005`);
  });

  it('says nothing about quotes when they have none', async () => {
    const customerId = await addCustomer({ name: 'Ingrid Ståhl' });
    const shown = (await get(`/privacy/customers/${customerId}/erasure`)).json<{
      outcomes: { table: string }[];
    }>();
    expect(shown.outcomes.map(({ table }) => table)).not.toContain('quotes');
  });
});

describe('deleting a member', () => {
  it('keeps the quotes they made and sent, without their name', async () => {
    const customerId = await addCustomer({ name: 'Ingrid Ståhl' });
    const both = await send(await draft(customerId, {}, johan), johan);
    const sent = await send(await draft(customerId), johan);
    const other = await send(await draft(customerId));
    const shown = (await get(`/privacy/members/${memberId.johan}/erasure`)).json<{
      outcomes: unknown[];
    }>();
    expect(shown.outcomes).toContainEqual({ table: 'quotes', action: 'anonymised', rows: 2 });
    const res = await post(`/privacy/members/${memberId.johan}/erase`, {
      email: people.johan.email,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await get(`/quotes/${both.id}`)).json()).toEqual({
      ...both,
      createdBy: null,
      sentBy: null,
    });
    expect((await get(`/quotes/${sent.id}`)).json()).toEqual({ ...sent, sentBy: null });
    expect((await get(`/quotes/${other.id}`)).json()).toEqual(other);
    expect(JSON.stringify(await t.db.select().from(quotes))).not.toContain(people.johan.id);
  });
});

// Each test creates both companies with everything in them, which can take longer than the usual 5 s.
describe('the demo quotes and invoices, and deleting a company', { timeout: 30_000 }, () => {
  const morning = new Date('2027-01-13T09:00:00.000Z');

  /** Both demo companies with their people, customers, details, quotes and invoices. */
  async function seedBoth(at = morning): Promise<{ id: string; slug: string; boss: Person }[]> {
    await t.reset();
    const made = [];
    for (const { slug, name, country, people: staff } of demoCompanies) {
      const id = await t.addCompany(slug, name, country);
      const all = [];
      for (const { name: who, email, role } of staff) {
        const person = await t.addPerson(who, email);
        await t.addMember(id, person.id, role);
        all.push({ person, role });
      }
      const boss = all.find(({ role }) => role === 'owner')?.person;
      if (boss === undefined) throw new Error(`${slug} has no Owner`);
      const scope = forCompany(t.db, id);
      const transaction = companyTransaction(t.db);
      const contacts = (ids: readonly string[]) => contactsInCompany(scope, t.db, ids);
      const sources = { cipher: cipher(), transaction, contacts };
      await seedDemoCustomers(scope, cipher(), slug, at);
      expect(await seedDemoDetails(id, transaction, cipher(), slug, at)).toBe(true);
      expect(await seedDemoDetails(id, transaction, cipher(), slug, at)).toBe(false);
      const quotesOf = () => seedDemoQuotes(scope, sources, { name, country }, slug, at);
      const invoicesOf = () => seedDemoInvoices(scope, sources, { name, country }, slug, at);
      expect(await quotesOf()).toBe(demoQuotes[slug]?.length);
      expect(await invoicesOf()).toBe(demoInvoices[slug]?.length);
      // A second run leaves them as they are.
      expect(await quotesOf()).toBe(0);
      expect(await invoicesOf()).toBe(0);
      made.push({ id, slug, boss });
    }
    return made;
  }

  // The seed goes back in steps of 24 hours, and a day on which the clocks change has 23 or 25. So
  // near midnight, an invoice from before the change can land on another day than its payment expects.
  it.each([
    ['the last hour of a winter day, with invoices from the summer', '2026-12-26T22:16:00.000Z'],
    [
      'the first hour of a summer day, with invoices from two clock changes ago',
      '2027-04-20T22:16:00.000Z',
    ],
  ])('can be written in %s', async (_when, moment) => {
    const at = new Date(moment);
    // Both countries' clocks show the same.
    const today = todayAt('SE', at);
    for (const { id } of await seedBoth(at)) {
      const rows = await forCompany(t.db, id).select().from(invoices);
      const paid = rows.flatMap(({ datedOn, paidOn }) =>
        paidOn === null ? [] : [{ datedOn, paidOn }],
      );
      expect(paid.length).toBeGreaterThan(3);
      expect(paid.filter(({ datedOn, paidOn }) => paidOn <= datedOn || paidOn > today)).toEqual([]);
    }
  });

  it('come in every status, numbered in the order they were sent', async () => {
    for (const { id, slug } of await seedBoth()) {
      const rows = await t.db
        .select()
        .from(quotes)
        .where(eq(quotes.companyId, id))
        .orderBy(asc(quotes.datedOn), asc(quotes.createdAt));
      const statuses = rows.map((row) => shownStatus(row, '2027-01-13'));
      expect(new Set(statuses), slug).toEqual(new Set(shownQuoteStatuses));
      const sent = rows.filter((row) => row.status !== 'draft');
      const prefix = demoDetails[slug as keyof typeof demoDetails].quoteNumbering.split('-')[0];
      // The count starts again in the new year.
      const nth = new Map<string, number>();
      for (const row of sent) {
        const year = row.datedOn.slice(0, 4);
        nth.set(year, (nth.get(year) ?? 0) + 1);
        expect(row.number).toBe(`${prefix}-${year}-${String(nth.get(year)).padStart(4, '0')}`);
      }
      expect(new Set(nth.keys())).toEqual(new Set(['2026', '2027']));
    }
  });

  it('has invoices in every status, one from a quote, numbered without gaps', async () => {
    for (const { id, slug } of await seedBoth()) {
      const rows = await t.db
        .select()
        .from(invoices)
        .where(eq(invoices.companyId, id))
        .orderBy(asc(invoices.datedOn), asc(invoices.createdAt));
      const statuses = rows.map((row) => {
        const original = rows.find(({ id: other }) => other === row.cancelsInvoiceId) ?? null;
        const cancellation = rows.find((other) => other.cancelsInvoiceId === row.id) ?? null;
        return shownInvoiceStatus(stateOf(row, { original, cancellation }), '2027-01-13');
      });
      expect(new Set(statuses), slug).toEqual(new Set(shownInvoiceStatuses));
      expect(rows.filter((row) => row.quoteId !== null)).toHaveLength(1);
      const prefix = demoDetails[slug as keyof typeof demoDetails].invoiceNumbering.split('-')[0];
      const nth = new Map<string, number>();
      for (const row of rows.filter(({ number }) => number !== null)) {
        const year = (row.datedOn as IsoDate).slice(0, 4);
        nth.set(year, (nth.get(year) ?? 0) + 1);
        expect(row.number).toBe(`${prefix}-${year}-${String(nth.get(year)).padStart(4, '0')}`);
      }
    }
  });

  it('go with their company, counters too, and leave the other company’s alone', async () => {
    const [ours, theirs] = await seedBoth();
    if (ours === undefined || theirs === undefined) throw new Error('two companies are needed');
    const astrid = await t.signIn(ours.slug, ours.boss);
    await t.reauthenticate(ours.slug, astrid, ours.boss);
    const res = await t.request('POST', `${api}/privacy/company/delete`, {
      cookies: [astrid],
      payload: { workspace, exported: true },
    });
    expect(res.statusCode, res.body).toBe(204);
    for (const table of [quotes, quoteLines, invoices, invoiceLines, documentCounters, customers]) {
      const left = await t.db.select({ companyId: table.companyId }).from(table);
      expect(left.length).toBeGreaterThan(0);
      expect(left.every((row) => row.companyId === theirs.id)).toBe(true);
    }
  });
});
