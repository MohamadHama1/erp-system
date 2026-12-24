// Quotes against the test database (SPEC-sales §3, §4, §7, §8, §14, §17, T42): who may see and change
// them (ADM-1), what the browser may not send (INP-4), what's missing before one can go out, the
// number and the lock, answers and "expired", numbers without gaps when 20 go out at once or one
// fails halfway, the copy that later changes don't reach, the seller's copy sealed (DB-3), the list,
// and no names or amounts in the logs (LOG-2). The cross-company half is tests/tenancy.db.test.ts,
// export and deletion are in personal-data.db.test.ts, and the time a list takes in
// speed.db.test.ts. Everyone here is made up.
import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import type { CompanyView } from '../../../shared/company/view.ts';
import type { SessionRole } from '../../../shared/identity/session.ts';
import type { LineInput } from '../../../shared/sales/lines.ts';
import type {
  Quote,
  QuoteInput,
  QuotePage,
  QuoteSearch,
  SalesBasis,
} from '../../../shared/sales/quote.ts';
import {
  companies,
  companyProfiles,
  customers,
  documentCounters,
  quoteLines,
  quotes,
  sessions,
} from '../../db/schema/index.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { companyTransaction } from '../identity/company-record.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { createQuotes } from './quotes.ts';

const swedish = 'nordvik-lund';
const german = 'bergmann-haustechnik';
const now = Date.parse('2027-01-13T09:00:00.000Z');
const today = '2027-01-13';
const day = 24 * 60 * 60_000;

const cast = {
  astrid: ['Astrid Lindqvist', 'owner', swedish],
  johan: ['Johan Ek', 'manager', swedish],
  layla: ['Layla Haddad', 'employee', swedish],
  katrin: ['Katrin Bergmann', 'owner', german],
} as const satisfies Record<string, readonly [string, SessionRole, string]>;
type Who = keyof typeof cast;

const swedishDetails = {
  name: 'Nordvik & Lund AB',
  street: 'Hamngatan 12',
  street2: null,
  postalCode: '111 47',
  city: 'Stockholm',
  paymentTermsDays: 30,
  privacyContact: null,
  quoteNumbering: 'O-{YYYY}-{0001}',
  invoiceNumbering: 'F-{YYYY}-{0001}',
  taxNumber: '559123-4561',
  vatNumber: 'SE559123456101',
  smallBusinessExempt: false,
  fSkatt: true,
};
const germanDetails = {
  name: 'Bergmann Haustechnik GmbH',
  street: 'Ehrenstraße 4',
  street2: null,
  postalCode: '50672',
  city: 'Köln',
  paymentTermsDays: 14,
  privacyContact: null,
  quoteNumbering: 'AN-{YYYY}-{0001}',
  invoiceNumbering: 'RE-{YYYY}-{0001}',
  taxNumber: '21/815/08150',
  vatNumber: null,
  smallBusinessExempt: false,
  state: 'NW',
  municipalDays: [],
  legalForm: 'gmbh',
  seat: 'Köln',
  registerCourt: 'Amtsgericht Köln',
  registerNumber: 'HRB 12345',
  directors: ['Greta Bergmann'],
  supervisoryChair: null,
};

let t: IdentityApp;
const companyIds = {} as Record<typeof swedish | typeof german, string>;
const people = {} as Record<Who, Person>;
const session = {} as Record<Who, string>;
let lindholm: string;
let hansen: string;

/** Moves the clock, and every session with it, so nobody is signed out for being idle. */
async function setClock(at: number): Promise<void> {
  t.clock.now = at;
  await t.db.update(sessions).set({
    createdAt: new Date(at - 60_000),
    lastSeenAt: new Date(at - 60_000),
    expiresAt: new Date(at + 8 * 60 * 60_000),
  });
}

const request = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  who: Who,
  payload?: object,
) =>
  t.request(method, `/api/c/${cast[who][2]}${path}`, {
    cookies: [session[who]],
    ...(payload === undefined ? {} : { payload }),
  });
const get = (id: string, who: Who = 'johan') => request('GET', `/quotes/${id}`, who);
const post = (path: string, payload?: object, who: Who = 'johan') =>
  request('POST', path, who, payload);
const put = (id: string, payload: object, who: Who = 'johan') =>
  request('PUT', `/quotes/${id}`, who, payload);
const remove = (id: string, who: Who = 'johan') => request('DELETE', `/quotes/${id}`, who);

const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; fields?: Record<string, string> } }>().error;
const refusal = (res: LightMyRequestResponse) => [res.statusCode, errorOf(res).code];
const missingIn = (res: LightMyRequestResponse) => {
  expect(refusal(res)).toEqual([422, 'NOT_READY']);
  return Object.keys(errorOf(res).fields ?? {});
};

const line = (over: Partial<LineInput> = {}): LineInput => ({
  description: 'Konsulttimmar',
  quantity: 7500,
  unit: 'hour',
  unitPrice: 85_000,
  vatRate: 'standard',
  exemptReason: null,
  ...over,
});
const input = (over: Partial<QuoteInput> = {}): QuoteInput => ({
  customerId: lindholm,
  lines: [line()],
  validUntil: '2027-02-12',
  reference: null,
  text: null,
  language: 'sv',
  ...over,
});

/** A draft, a moment after the last one, so the list has an order. */
async function draft(over: Partial<QuoteInput> = {}, who: Who = 'johan'): Promise<Quote> {
  t.clock.now += 1;
  const res = await post('/quotes', input(over), who);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Quote>();
}
const send = (quote: Quote, who: Who = 'johan', total = quote.totals?.total ?? 0) =>
  post(`/quotes/${quote.id}/send`, { updatedAt: quote.updatedAt, total }, who);
async function sent(over: Partial<QuoteInput> = {}, who: Who = 'johan'): Promise<Quote> {
  const res = await send(await draft(over, who), who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Quote>();
}
const answer = (id: string, from: string, to: string, who: Who = 'johan') =>
  post(`/quotes/${id}/answer`, { from, to }, who);
async function answered(to: 'accepted' | 'rejected', over: Partial<QuoteInput> = {}) {
  const res = await answer((await sent(over)).id, 'sent', to);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Quote>();
}
const search = async (over: Partial<QuoteSearch> = {}, who: Who = 'johan') => {
  const all = { search: '', status: null, customerId: null, year: null, page: 1 };
  const res = await post('/quotes/search', { ...all, ...over }, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<QuotePage>();
};
const numbersIn = (page: QuotePage) => page.items.map((item) => item.number);

async function addCustomer(
  workspace: keyof typeof companyIds,
  name: string,
  more: Partial<typeof customers.$inferInsert> = {},
): Promise<string> {
  const id = randomUUID();
  const at = new Date(now);
  await t.db.insert(customers).values({
    id,
    companyId: companyIds[workspace],
    kind: 'company',
    name,
    country: 'SE',
    createdAt: at,
    updatedAt: at,
    ...more,
  });
  return id;
}
const setCustomer = (id: string, change: Partial<typeof customers.$inferInsert>) =>
  t.db.update(customers).set(change).where(eq(customers.id, id));
const setProfile = (
  workspace: keyof typeof companyIds,
  change: Partial<typeof companyProfiles.$inferInsert>,
) =>
  t.db
    .update(companyProfiles)
    .set(change)
    .where(eq(companyProfiles.companyId, companyIds[workspace]));

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  companyIds[swedish] = await t.addCompany(swedish, swedishDetails.name);
  companyIds[german] = await t.addCompany(german, germanDetails.name, 'DE');
  for (const who of Object.keys(cast) as Who[]) {
    const [name, role, workspace] = cast[who];
    people[who] = await t.addPerson(name, `${who}@${workspace}.example`);
    await t.addMember(companyIds[workspace], people[who].id, role);
    session[who] = await t.signIn(workspace, people[who]);
  }
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await setClock(now);
  await t.db.delete(quotes);
  await t.db.delete(documentCounters);
  await t.db.delete(customers);
  await t.db.delete(companyProfiles);
  await t.db.update(companies).set({ country: 'SE' }).where(eq(companies.slug, swedish));
  for (const [who, details] of [
    ['astrid', swedishDetails],
    ['katrin', germanDetails],
  ] as const) {
    const res = await request('PUT', '/company', who, details);
    expect(res.statusCode, res.body).toBe(200);
  }
  lindholm = await addCustomer(swedish, 'Lindholm Bygg AB', {
    contactPerson: 'Eva Berg',
    email: 'eva@lindholm-bygg.example',
    street: 'Kajgatan 4',
    postalCode: '211 19',
    city: 'Malmö',
  });
  hansen = await addCustomer(german, 'Hansen Bau GmbH', {
    street: 'Hafenstraße 5',
    postalCode: '20095',
    city: 'Hamburg',
    country: 'DE',
  });
});

describe('who may use quotes (ADM-1)', () => {
  it('is Owners and Managers, on every route', async () => {
    const quote = await draft();
    const { id } = quote;
    const all = { search: '', status: null, customerId: null, year: null, page: 1 };
    const routes = [
      ['POST', '/quotes/search', all],
      ['GET', '/quotes/basis', undefined],
      ['GET', `/quotes/${id}`, undefined],
      ['POST', '/quotes', input()],
      ['PUT', `/quotes/${id}`, { ...input(), updatedAt: quote.updatedAt }],
      ['POST', `/quotes/${id}/copy`, undefined],
      ['POST', `/quotes/${id}/send`, { updatedAt: quote.updatedAt, total: 1 }],
      ['POST', `/quotes/${id}/answer`, { from: 'sent', to: 'accepted' }],
      ['DELETE', `/quotes/${id}`, undefined],
    ] as const;
    for (const [method, path, payload] of routes) {
      const res = await request(method, path, 'layla', payload);
      expect(refusal(res), `${method} ${path}`).toEqual([403, 'FORBIDDEN']);
    }
    expect((await get(id)).json()).toEqual(quote);
    for (const who of ['astrid', 'johan'] as const) {
      for (const [method, path, payload] of routes.slice(0, 4)) {
        const res = await request(method, path, who, payload);
        expect(res.statusCode, `${who} ${method} ${path}`).toBeLessThan(300);
      }
    }
  });

  it('refuses every change without the CSRF token (SES-3)', async () => {
    const quote = await draft();
    const base = `/api/c/${swedish}/quotes`;
    for (const [method, url, payload] of [
      ['POST', base, input()],
      ['PUT', `${base}/${quote.id}`, { ...input(), updatedAt: quote.updatedAt }],
      ['DELETE', `${base}/${quote.id}`, undefined],
      ['POST', `${base}/${quote.id}/send`, { updatedAt: quote.updatedAt, total: 796_875 }],
      ['POST', `${base}/${quote.id}/answer`, { from: 'sent', to: 'accepted' }],
      ['POST', `${base}/${quote.id}/copy`, undefined],
    ] as const) {
      const res = await t.app.inject({
        method,
        url,
        remoteAddress: '10.41.0.9',
        headers: { cookie: session.johan, origin: 'https://evil.example' },
        ...(payload === undefined ? {} : { payload }),
      });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
    expect((await get(quote.id)).json()).toEqual(quote);
  });
});

describe('a draft', () => {
  it('is kept as typed, with its totals worked out by the server', async () => {
    const quote = await draft({
      lines: [
        line(),
        line({ description: 'Hyllplan\ni ek', quantity: 1000, unit: 'piece', unitPrice: 124_900 }),
        line({
          description: 'Lunch',
          quantity: 3000,
          unit: 'piece',
          unitPrice: 14_550,
          vatRate: 'reduced',
        }),
      ],
      reference: 'Projekt Villa 12',
      text: 'Leverans\ni vecka 6.',
    });
    expect(quote).toMatchObject({
      status: 'draft',
      number: null,
      customer: { id: lindholm, name: 'Lindholm Bygg AB', archived: false },
      validUntil: '2027-02-12',
      reference: 'Projekt Villa 12',
      text: 'Leverans\ni vecka 6.',
      language: 'sv',
      sentOn: null,
      answeredOn: null,
      smallBusinessExempt: false,
      buyer: {
        name: 'Lindholm Bygg AB',
        street: 'Kajgatan 4',
        postalCode: '211 19',
        city: 'Malmö',
        country: 'SE',
      },
      totals: {
        perRate: [
          { basisPoints: 2500, net: 762_400, vat: 190_600 },
          { basisPoints: 1200, net: 43_650, vat: 5238 },
        ],
        net: 806_050,
        vat: 195_838,
        total: 1_001_888,
      },
      missing: { quote: [], company: [] },
      createdBy: 'Johan Ek',
      sentBy: null,
    });
    expect(quote.lines.map((one) => [one.description, one.basisPoints, one.net])).toEqual([
      ['Konsulttimmar', 2500, 637_500],
      ['Hyllplan\ni ek', 2500, 124_900],
      ['Lunch', 1200, 43_650],
    ]);
    // Nothing worked out is stored until it's sent.
    const [row] = await t.db.select().from(quotes);
    expect(row).toMatchObject({ number: null, seller: null, total: null, keepUntil: null });
  });

  it('may be incomplete, and says what’s missing before it can be sent', async () => {
    const quote = await draft({ customerId: null, lines: [], validUntil: null });
    expect(quote).toMatchObject({
      customer: null,
      buyer: null,
      missing: { quote: ['customer', 'validUntil', 'lines'], company: [] },
    });
    expect(quote.totals).toMatchObject({ net: 0, vat: 0, total: 0 });
  });

  it.each([
    ['a total', { total: 1 }],
    ['a number', { number: 'O-2027-0001' }],
    ['a status', { status: 'sent' }],
    ['a VAT percentage', { lines: [{ ...line(), basisPoints: 0 }] }],
    ['a net amount', { lines: [{ ...line(), net: 1 }] }],
    ['a quantity of nothing', { lines: [line({ quantity: 0 })] }],
    ['a fraction of an öre', { lines: [line({ unitPrice: 0.5 })] }],
    ['101 lines', { lines: Array.from({ length: 101 }, () => line()) }],
    ['a date that doesn’t exist', { validUntil: '2027-02-30' }],
  ])('refuses %s from the browser (INP-4)', async (_name, over) => {
    const res = await post('/quotes', { ...input(), ...over });
    expect(refusal(res)).toEqual([422, 'VALIDATION_FAILED']);
    expect(await t.db.$count(quotes)).toBe(0);
  });

  it('refuses a customer who isn’t the company’s, is archived or doesn’t exist', async () => {
    const archived = await addCustomer(swedish, 'Gamla Kunden AB', { archivedAt: new Date(now) });
    for (const customerId of [hansen, archived, randomUUID()]) {
      const res = await post('/quotes', input({ customerId }));
      expect([res.statusCode, errorOf(res).fields]).toEqual([
        422,
        { 'body.customerId': 'cannot_be_chosen' },
      ]);
    }
  });

  it('refuses a rate the country doesn’t have', async () => {
    const lines = [line({ vatRate: 'food' })];
    const res = await post('/quotes', input({ customerId: hansen, lines }), 'katrin');
    expect([res.statusCode, errorOf(res).fields]).toEqual([
      422,
      { 'body.lines': 'cannot_be_chosen' },
    ]);
    expect((await post('/quotes', input({ lines }))).statusCode).toBe(201);
  });

  it('is changed as a whole, lines included', async () => {
    const quote = await draft({ lines: [line(), line({ description: 'Resa' })] });
    await setClock(now + 60_000);
    const res = await put(quote.id, {
      ...input({ lines: [line({ description: 'Resa' }), line({ description: 'Montage' })] }),
      customerId: null,
      updatedAt: quote.updatedAt,
    });
    expect(res.statusCode, res.body).toBe(200);
    const saved = res.json<Quote>();
    expect(saved.lines.map((one) => one.description)).toEqual(['Resa', 'Montage']);
    expect(saved).toMatchObject({ customer: null, createdAt: quote.createdAt });
    expect(saved.updatedAt > quote.updatedAt).toBe(true);
    expect(await t.db.$count(quoteLines)).toBe(2);
  });

  it('keeps a customer who was archived since, and can’t be sent to them', async () => {
    const quote = await draft();
    await setCustomer(lindholm, { archivedAt: new Date(now) });
    const res = await put(quote.id, {
      ...input({ reference: 'Rättad' }),
      updatedAt: quote.updatedAt,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(missingIn(await send(res.json<Quote>()))).toEqual(['quote.customerArchived']);
  });

  it('isn’t saved over someone else’s change', async () => {
    const quote = await draft();
    const saves = await Promise.all(
      ['Ett', 'Två'].map((reference) =>
        put(quote.id, { ...input({ reference }), updatedAt: quote.updatedAt }),
      ),
    );
    expect(saves.map((res) => res.statusCode).sort()).toEqual([200, 409]);
    const refused = saves.find((res) => res.statusCode === 409);
    expect(refused === undefined ? null : errorOf(refused).code).toBe('CHANGED_MEANWHILE');
  });

  it('can be deleted, with its lines', async () => {
    const quote = await draft();
    expect((await remove(quote.id)).statusCode).toBe(204);
    expect((await get(quote.id)).statusCode).toBe(404);
    expect((await remove(quote.id)).statusCode).toBe(404);
    expect(await t.db.$count(quoteLines)).toBe(0);
  });

  it('shows a total only as long as there is one that fits', async () => {
    const lines = [line({ quantity: 99_999_999, unitPrice: 999_999_999 })];
    const quote = await draft({ lines });
    expect(quote).toMatchObject({ totals: null, missing: { quote: ['total'] } });
    expect(quote.lines[0]?.net).toBeNull();
    expect((await search()).items[0]?.total).toBeNull();
    expect(missingIn(await send(quote))).toEqual(['quote.total']);
  });
});

describe('sending (§3)', () => {
  it('gives it its number and today’s date, and stores the server’s totals', async () => {
    const quote = await sent({
      lines: [
        line(),
        line({ quantity: 1000, unit: 'piece', unitPrice: 124_900 }),
        line({ quantity: 3000, unit: 'piece', unitPrice: 14_550, vatRate: 'reduced' }),
      ],
    });
    expect(quote).toMatchObject({
      status: 'sent',
      number: 'O-2027-0001',
      sentOn: today,
      sentBy: 'Johan Ek',
      notes: [expect.stringContaining('F-skatt')],
      seller: { name: 'Nordvik & Lund AB', taxNumber: '559123-4561', register: null },
      totals: { net: 806_050, vat: 195_838, total: 1_001_888 },
      missing: { quote: [], company: [] },
    });
    const [row] = await t.db.select().from(quotes);
    expect(row).toMatchObject({ net: 806_050, vat: 195_838, total: 1_001_888 });
    // Two years after "valid until", unless it's accepted (§11).
    expect(row?.keepUntil).toBe('2029-02-12');
    const stored = await t.db.select().from(quoteLines).orderBy(asc(quoteLines.position));
    expect(stored.map(({ basisPoints, net }) => [basisPoints, net])).toEqual([
      [2500, 637_500],
      [2500, 124_900],
      [1200, 43_650],
    ]);
  });

  it('works the German example out to the cent, with the GmbH’s register details', async () => {
    const quote = await sent(
      {
        customerId: hansen,
        language: 'de',
        lines: [
          line({ unitPrice: 8500 }),
          line({ quantity: 1000, unitPrice: 12_490 }),
          line({ quantity: 3000, unitPrice: 1455, vatRate: 'reduced' }),
        ],
      },
      'katrin',
    );
    expect(quote).toMatchObject({
      number: 'AN-2027-0001',
      totals: { net: 80_605, vat: 14_792, total: 95_397 },
      seller: {
        taxNumber: '21/815/08150',
        register: { court: 'Amtsgericht Köln', number: 'HRB 12345', directors: ['Greta Bergmann'] },
      },
    });
  });

  it('has no VAT with the small-business exemption, and says why', async () => {
    await setProfile(swedish, { smallBusinessExempt: true });
    const quote = await draft();
    expect(quote).toMatchObject({ smallBusinessExempt: true, totals: { total: 637_500 } });
    const res = (await send(quote)).json<Quote>();
    expect(res).toMatchObject({
      smallBusinessExempt: true,
      totals: { net: 637_500, vat: 0, total: 637_500 },
      seller: { vatNumber: null },
      notes: [expect.stringContaining('undantagen från momsplikt'), expect.any(String)],
    });
    expect(res.lines[0]).toMatchObject({ vatRate: null, basisPoints: 0 });
    // It stays that way when the exemption ends.
    await setProfile(swedish, { smallBusinessExempt: false });
    expect((await get(quote.id)).json()).toEqual(res);
  });

  it.each([
    ['a customer', { customerId: null }, 'quote.customer'],
    ['a line', { lines: [] }, 'quote.lines'],
    ['a rate on every line', { lines: [line({ vatRate: null })] }, 'quote.vatRates'],
    ['something to pay', { lines: [line({ unitPrice: 0 })] }, 'quote.total'],
    ['a valid-until date', { validUntil: null }, 'quote.validUntil'],
    ['a valid-until date that hasn’t passed', { validUntil: '2027-01-12' }, 'quote.validUntilPast'],
    [
      'no rate below zero',
      { lines: [line(), line({ unitPrice: -1, vatRate: 'reduced' })] },
      'quote.rateBelowZero',
    ],
  ])('needs %s', async (_name, over, field) => {
    const quote = await draft(over);
    expect(missingIn(await send(quote))).toEqual([field]);
    expect((await get(quote.id)).json()).toEqual(quote);
    expect(await t.db.$count(documentCounters)).toBe(0);
  });

  it.each([
    [swedish, 'street'],
    [swedish, 'postalCode'],
    [swedish, 'city'],
    [german, 'seat'],
    [german, 'registerCourt'],
    [german, 'registerNumber'],
    [german, 'legalForm'],
  ] as const)('at %s needs the company’s %s', async (workspace, field) => {
    await setProfile(workspace, { [field]: null });
    const who = workspace === german ? 'katrin' : 'johan';
    const quote = await draft({ customerId: workspace === german ? hansen : lindholm }, who);
    expect(quote.missing).toEqual({ quote: [], company: [field] });
    expect(missingIn(await send(quote, who))).toEqual([`company.${field}`]);
    const basis = (await request('GET', '/quotes/basis', who)).json<SalesBasis>();
    expect(basis).toEqual({ smallBusinessExempt: false, today, missing: [field] });
  });

  it('happens only for the version and the total the person saw', async () => {
    const quote = await draft();
    expect(refusal(await send(quote, 'johan', 796_874))).toEqual([409, 'CHANGED_MEANWHILE']);
    const stale = { updatedAt: new Date(now - 1).toISOString(), total: 796_875 };
    const res = await post(`/quotes/${quote.id}/send`, stale);
    expect(refusal(res)).toEqual([409, 'CHANGED_MEANWHILE']);
    // The exemption was switched on since the page was opened: the total is another one now.
    await setProfile(swedish, { smallBusinessExempt: true });
    expect(refusal(await send(quote))).toEqual([409, 'CHANGED_MEANWHILE']);
    expect(await t.db.$count(documentCounters)).toBe(0);
    expect((await get(quote.id)).json<Quote>().status).toBe('draft');
  });

  it('locks it: no route changes it any more, whatever came of it', async () => {
    const open = await sent();
    for (const quote of [open, await answered('accepted'), await answered('rejected')]) {
      const attempts = [
        await put(quote.id, { ...input({ reference: 'Ny' }), updatedAt: quote.updatedAt }),
        await remove(quote.id),
        await send(quote),
      ];
      expect(attempts.map(refusal)).toEqual(attempts.map(() => [409, 'ALREADY_ISSUED']));
      expect((await get(quote.id)).json()).toEqual(quote);
    }
  });

  it('keeps what it printed when the company and the customer change (§8)', async () => {
    const quote = await sent();
    const moved = { ...swedishDetails, name: 'Nordvik AB', street: 'Nya vägen 1', fSkatt: false };
    expect((await request('PUT', '/company', 'astrid', moved)).statusCode).toBe(200);
    await setCustomer(lindholm, { name: 'Lindholm & Son AB', city: 'Lund' });
    const later = (await get(quote.id)).json<Quote>();
    expect(later).toEqual({
      ...quote,
      customer: { ...quote.customer, name: 'Lindholm & Son AB' },
    });
    expect(later.buyer).toMatchObject({ name: 'Lindholm Bygg AB', city: 'Malmö' });
    await request('PUT', '/company', 'astrid', swedishDetails);
  });

  it('keeps the seller’s details sealed, bound to their quote (DB-3)', async () => {
    const [one, two] = [await sent(), await sent()];
    const rows = await t.db.select().from(quotes);
    expect(JSON.stringify(rows)).not.toContain('559123');
    const sealedIn = (id: string) => rows.find((row) => row.id === id)?.seller ?? '';
    await t.db
      .update(quotes)
      .set({ seller: sealedIn(one.id) })
      .where(eq(quotes.id, two.id));
    expect((await get(two.id)).statusCode).toBe(500);
    expect((await get(one.id)).statusCode).toBe(200);
  });

  it('prints the buyer’s name and address, and no contact person (DB-5)', async () => {
    await sent();
    const [row] = await t.db.select().from(quotes);
    expect([row?.buyerName, row?.buyerAddress]).toEqual([
      'Lindholm Bygg AB',
      { street: 'Kajgatan 4', street2: null, postalCode: '211 19', city: 'Malmö', country: 'SE' },
    ]);
  });
});

describe('numbers (§7)', () => {
  const counters = () =>
    t.db
      .select({ year: documentCounters.year, last: documentCounters.last })
      .from(documentCounters)
      .orderBy(asc(documentCounters.year));

  it('go to 20 quotes sent at once in a row, without a gap', async () => {
    const drafts = [];
    for (let i = 0; i < 20; i += 1) drafts.push(await draft());
    const results = await Promise.all(drafts.map((quote) => send(quote)));
    expect(results.map((res) => res.statusCode)).toEqual(drafts.map(() => 200));
    const numbers = results.map((res) => res.json<Quote>().number).sort();
    expect(numbers).toEqual(drafts.map((_, i) => `O-2027-${String(i + 1).padStart(4, '0')}`));
  });

  it('give one number when the same quote is sent twice at once', async () => {
    const quote = await draft();
    const results = await Promise.all([send(quote), send(quote), send(quote)]);
    expect(results.map((res) => res.statusCode).sort()).toEqual([200, 409, 409]);
    expect(await counters()).toEqual([{ year: 2027, last: 1 }]);
  });

  it('leave no gap when something fails after the number was given', async () => {
    const [one, two] = [await draft(), await draft()];
    const cipher = createFieldCipher(t.config.dataKey);
    /** The company's transactions, whose quotes can't be written. */
    const failing = createQuotes({
      cipher,
      names: () => Promise.resolve(new Map()),
      transaction: (companyId, work) =>
        companyTransaction(t.db)(companyId, async (scope, record) => {
          const broken: CompanyScope = {
            ...scope,
            update(table) {
              if ((table as unknown) === quotes) throw new Error('the disk is full');
              return scope.update(table);
            },
          };
          return work(broken, record);
        }),
    });
    const at = { basedOn: new Date(one.updatedAt), total: 796_875, now: new Date(now) };
    await expect(failing.send(companyIds[swedish], people.johan.id, one.id, at)).rejects.toThrow(
      'the disk is full',
    );
    expect(await counters()).toEqual([]);
    expect((await get(one.id)).json()).toEqual(one);
    expect((await send(two)).json<Quote>().number).toBe('O-2027-0001');
    expect((await send(one)).json<Quote>().number).toBe('O-2027-0002');
  });

  it('start again each year, by the company’s own clock', async () => {
    await sent();
    // 23:30 on New Year's Eve in London is already 2028 in Stockholm.
    await setClock(Date.parse('2027-12-31T23:30:00.000Z'));
    const quote = await sent({ validUntil: '2028-02-01' });
    expect([quote.number, quote.sentOn]).toEqual(['O-2028-0001', '2028-01-01']);
    expect(await counters()).toEqual([
      { year: 2027, last: 1 },
      { year: 2028, last: 1 },
    ]);
  });

  it('go on in a format without a year', async () => {
    await setProfile(swedish, { quoteNumbering: 'OFF-{001}' });
    expect((await sent()).number).toBe('OFF-001');
    await setClock(now + 365 * day);
    expect((await sent({ validUntil: '2028-06-01' })).number).toBe('OFF-002');
    expect(await counters()).toEqual([{ year: 0, last: 2 }]);
  });

  it('are each company’s own', async () => {
    await sent();
    expect((await sent({ customerId: hansen }, 'katrin')).number).toBe('AN-2027-0001');
  });

  it('lock the company’s country with the first quote, and the format with the first sent', async () => {
    const company = async () => {
      const { countryLocked, numberingLocked, nextNumbers } = (
        await request('GET', '/company', 'astrid')
      ).json<CompanyView>();
      return [countryLocked, numberingLocked.quote, nextNumbers.quote];
    };
    expect(await company()).toEqual([false, false, 'O-2027-0001']);
    const quote = await draft();
    expect(await company()).toEqual([true, false, 'O-2027-0001']);
    await send(quote);
    expect(await company()).toEqual([true, true, 'O-2027-0002']);
    const other = { ...swedishDetails, quoteNumbering: 'OFF-{0001}' };
    expect(refusal(await request('PUT', '/company', 'astrid', other))).toEqual([
      409,
      'NUMBERING_LOCKED',
    ]);
    // A deleted customer can take the only quote with them: the series stays.
    await t.db.delete(quotes);
    expect(await company()).toEqual([true, true, 'O-2027-0002']);
  });
});

describe('the customer’s answer (§3)', () => {
  it('is entered, kept as long as the law asks, and undone', async () => {
    const quote = await sent();
    const accepted = (await answer(quote.id, 'sent', 'accepted')).json<Quote>();
    expect(accepted).toMatchObject({ status: 'accepted', answeredOn: today });
    // Eight years in Sweden, from the year it was accepted (§11).
    const kept = async () => (await t.db.select().from(quotes))[0]?.keepUntil;
    expect(await kept()).toBe('2035-12-31');
    const undone = (await answer(quote.id, 'accepted', 'sent')).json<Quote>();
    expect(undone).toMatchObject({ status: 'sent', answeredOn: null });
    expect(await kept()).toBe('2029-02-12');
    const rejected = (await answer(quote.id, 'sent', 'rejected')).json<Quote>();
    expect(rejected).toMatchObject({ status: 'rejected', answeredOn: today });
    expect(await kept()).toBe('2029-02-12');
  });

  it('starts from the status that was shown', async () => {
    const quote = await sent();
    const both = await Promise.all([
      answer(quote.id, 'sent', 'accepted'),
      answer(quote.id, 'sent', 'rejected'),
    ]);
    expect(both.map((res) => res.statusCode).sort()).toEqual([200, 409]);
    expect(refusal(await answer((await draft()).id, 'sent', 'accepted'))).toEqual([
      409,
      'CHANGED_MEANWHILE',
    ]);
    expect(refusal(await answer(quote.id, 'accepted', 'rejected'))).toEqual([
      422,
      'VALIDATION_FAILED',
    ]);
    expect(refusal(await answer(randomUUID(), 'sent', 'accepted'))).toEqual([404, 'NOT_FOUND']);
  });

  it('can still come once it has expired, which it does at the end of the company’s day', async () => {
    const quote = await sent({ validUntil: today });
    // 23:30 in Stockholm, then half past midnight.
    await setClock(Date.parse('2027-01-13T22:30:00.000Z'));
    expect((await get(quote.id)).json<Quote>().status).toBe('sent');
    await setClock(Date.parse('2027-01-13T23:30:00.000Z'));
    expect((await get(quote.id)).json<Quote>().status).toBe('expired');
    const res = (await answer(quote.id, 'sent', 'accepted')).json<Quote>();
    expect(res).toMatchObject({ status: 'accepted', answeredOn: '2027-01-14' });
  });

  it('can’t be undone once the customer was deleted: it’s only kept because it was accepted', async () => {
    const quote = await answered('accepted');
    await t.db.delete(customers).where(eq(customers.id, lindholm));
    expect((await get(quote.id)).json()).toEqual({ ...quote, customer: null });
    expect(refusal(await answer(quote.id, 'accepted', 'sent'))).toEqual([409, 'CUSTOMER_DELETED']);
  });
});

describe('copying to a new draft (§3)', () => {
  it('takes the customer, the lines and the texts, with a new date', async () => {
    const over = {
      reference: 'Villa 12',
      text: 'Tack!',
      language: 'en' as const,
      lines: [
        line({ description: 'Resa', vatRate: 'exempt', exemptReason: '10 kap. 6 §' }),
        line(),
        line({ description: 'Rabatt', unitPrice: -5000 }),
      ],
      validUntil: today,
    };
    const quote = await sent(over);
    await setClock(now + 10 * day);
    const res = await post(`/quotes/${quote.id}/copy`, undefined, 'astrid');
    expect(res.statusCode, res.body).toBe(201);
    const copy = res.json<Quote>();
    expect(copy).toMatchObject({
      status: 'draft',
      number: null,
      customer: quote.customer,
      reference: 'Villa 12',
      text: 'Tack!',
      language: 'en',
      lines: quote.lines,
      validUntil: '2027-02-22',
      sentOn: null,
      createdBy: 'Astrid Lindqvist',
      sentBy: null,
    });
    expect(copy.id).not.toBe(quote.id);
    expect((await get(quote.id)).json<Quote>().number).toBe('O-2027-0001');
    expect((await post(`/quotes/${randomUUID()}/copy`)).statusCode).toBe(404);
  });
});

describe('the list', () => {
  it('has every quote, the newest first, with a draft’s total as it is today', async () => {
    const first = await sent();
    await setClock(now + day);
    const second = await draft({ customerId: null, reference: 'Utkast' });
    const page = await search();
    expect(page).toMatchObject({ total: 2, page: 1, years: { from: 2027, to: 2027 } });
    expect(page.items).toEqual([
      {
        id: second.id,
        number: null,
        status: 'draft',
        customerName: null,
        reference: 'Utkast',
        datedOn: '2027-01-14',
        validUntil: '2027-02-12',
        total: 796_875,
      },
      {
        id: first.id,
        number: 'O-2027-0001',
        status: 'sent',
        customerName: 'Lindholm Bygg AB',
        reference: null,
        datedOn: today,
        validUntil: '2027-02-12',
        total: 796_875,
      },
    ]);
    await setProfile(swedish, { smallBusinessExempt: true });
    expect((await search()).items.map((item) => item.total)).toEqual([637_500, 796_875]);
  });

  it('is empty for a company without any', async () => {
    expect(await search()).toEqual({ items: [], total: 0, page: 1, years: null, customer: null });
  });

  it('finds a quote by its number, its customer or their reference', async () => {
    const muller = await addCustomer(swedish, 'Müller & Söner AB');
    await sent({ reference: 'Villa 100%' });
    await sent({ customerId: muller });
    await draft({ customerId: muller, reference: 'Garage' });
    expect(numbersIn(await search({ search: '2027-0002' }))).toEqual(['O-2027-0002']);
    expect(numbersIn(await search({ search: 'muller' }))).toEqual([null, 'O-2027-0002']);
    expect(numbersIn(await search({ search: 'villa' }))).toEqual(['O-2027-0001']);
    expect(numbersIn(await search({ search: '100%' }))).toEqual(['O-2027-0001']);
    expect(numbersIn(await search({ search: '%' }))).toEqual(['O-2027-0001']);
    expect(await search({ search: 'Hansen' })).toMatchObject({ items: [], total: 0 });
  });

  it('looks for a sent quote’s buyer by the name it prints', async () => {
    await sent();
    await setCustomer(lindholm, { name: 'Berg & Co AB' });
    expect((await search({ search: 'lindholm' })).items[0]?.customerName).toBe('Lindholm Bygg AB');
    expect((await search({ search: 'berg & co' })).total).toBe(0);
  });

  it('is narrowed by status, with expired apart from sent', async () => {
    await answered('accepted');
    await answered('rejected');
    const soon = await sent({ validUntil: '2027-01-14' });
    const later = await sent({ validUntil: '2027-03-01' });
    await draft();
    await setClock(now + 2 * day);
    const only = async (status: QuoteSearch['status']) => {
      const page = await search({ status });
      expect(page.total).toBe(page.items.length);
      expect(page.items.every((item) => item.status === status)).toBe(true);
      return numbersIn(page);
    };
    expect(await only('draft')).toEqual([null]);
    expect(await only('sent')).toEqual([later.number]);
    expect(await only('expired')).toEqual([soon.number]);
    expect(await only('accepted')).toEqual(['O-2027-0001']);
    expect(await only('rejected')).toEqual(['O-2027-0002']);
  });

  it('is narrowed by customer and by year', async () => {
    const other = await addCustomer(swedish, 'Kafé Måsen');
    await sent();
    await setClock(Date.parse('2028-02-01T09:00:00.000Z'));
    await sent({ customerId: other, validUntil: '2028-03-01' });
    const theirs = await search({ customerId: other });
    expect(numbersIn(theirs)).toEqual(['O-2028-0001']);
    expect(theirs).toMatchObject({
      years: { from: 2027, to: 2028 },
      customer: { id: other, name: 'Kafé Måsen' },
    });
    expect(numbersIn(await search({ year: 2027 }))).toEqual(['O-2027-0001']);
    expect(numbersIn(await search({ year: 2029 }))).toEqual([]);
    // Another company's customer is nobody here.
    expect(await search({ customerId: hansen })).toMatchObject({ items: [], customer: null });
  });

  it('comes in pages of 50, each quote on one of them', async () => {
    const at = new Date(now);
    const ids = Array.from({ length: 53 }, () => randomUUID());
    await t.db.insert(quotes).values(
      ids.map((id) => ({
        id,
        companyId: companyIds[swedish],
        status: 'draft' as const,
        datedOn: today,
        language: 'sv' as const,
        createdAt: at,
        updatedAt: at,
      })),
    );
    const pages = [await search(), await search({ page: 2 }), await search({ page: 3 })];
    expect(pages.map((page) => [page.items.length, page.total])).toEqual([
      [50, 53],
      [3, 53],
      [0, 53],
    ]);
    const listed = pages.flatMap((page) => page.items.map((item) => item.id));
    expect(listed.sort()).toEqual([...ids].sort());
  });
});

it('keeps names, texts and amounts out of the logs (LOG-2)', async () => {
  const quote = await draft({
    lines: [line({ description: 'Hemlig rådgivning', unitPrice: 123_457 })],
    reference: 'Hemlig referens',
    text: 'Hemlig text',
  });
  await search({ search: 'Lindholm' });
  await search({ customerId: lindholm });
  await send(quote, 'johan', 1);
  expect((await send(quote)).statusCode).toBe(200);
  await put(quote.id, { ...input(), updatedAt: quote.updatedAt });
  await answer(quote.id, 'sent', 'accepted');
  await post(`/quotes/${quote.id}/copy`);
  const logged = t.logText() + JSON.stringify(await t.stored('access_denied'));
  for (const secret of ['Hemlig', 'Lindholm', 'Kajgatan', '123457', '925928', '559123', 'O-2027']) {
    expect(logged, secret).not.toContain(secret);
  }
});
