// Invoices against the test database (SPEC-sales §5, §7, §8, §10, §14, §17, T43): who may see and
// change them (ADM-1), what the browser may not send (INP-4), every detail that's missing before one
// can be issued, the VAT rates of the last day of supply, what has to be confirmed, the number and the
// lock, numbers without gaps when 20 are issued at once or one fails halfway, invoices from quotes, the
// copy that later changes don't reach (DB-3), the list, and no names or amounts in the logs (LOG-2).
// The database's own lock is in invoice-lock.db.test.ts, the cross-company half in
// tests/tenancy.db.test.ts. Everyone here is made up.
import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { IdentityApp } from '../../../../tests/setup/identity-app.ts';
import {
  createSalesApp,
  day,
  errorOf,
  german,
  line,
  missingIn,
  now,
  refusal,
  swedish,
  swedishDetails,
  today,
  type SalesApp,
  type Who,
} from '../../../../tests/setup/sales-app.ts';
import type { CompanyView } from '../../../shared/company/view.ts';
import type {
  Invoice,
  InvoiceInput,
  InvoicePage,
  InvoiceReview,
  InvoiceSearch,
} from '../../../shared/sales/invoice.ts';
import type { Quote } from '../../../shared/sales/quote.ts';
import { customers, documentCounters, invoiceLines, invoices } from '../../db/schema/index.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { companyTransaction } from '../identity/company-record.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { createInvoices } from './invoices.ts';

let app: SalesApp;
let t: IdentityApp;
let lindholm: string;
let hansen: string;

const request: SalesApp['request'] = (...args) => app.request(...args);
const setClock: SalesApp['setClock'] = (at) => app.setClock(at);
const addCustomer: SalesApp['addCustomer'] = (...args) => app.addCustomer(...args);
const setCustomer: SalesApp['setCustomer'] = (...args) => app.setCustomer(...args);
const setProfile: SalesApp['setProfile'] = (...args) => app.setProfile(...args);
const get = (id: string, who: Who = 'johan') => request('GET', `/invoices/${id}`, who);
const post = (path: string, payload?: object, who: Who = 'johan') =>
  request('POST', path, who, payload);
const put = (id: string, payload: object, who: Who = 'johan') =>
  request('PUT', `/invoices/${id}`, who, payload);
const remove = (id: string, who: Who = 'johan') => request('DELETE', `/invoices/${id}`, who);

const input = (over: Partial<InvoiceInput> = {}): InvoiceInput => ({
  customerId: lindholm,
  lines: [line()],
  supplyFrom: '2027-01-11',
  supplyTo: '2027-01-12',
  paymentTermsDays: 30,
  reference: null,
  text: null,
  language: 'sv',
  ...over,
});
/** What the German company sends the Hamburg customer. */
const germanInput = (over: Partial<InvoiceInput> = {}) =>
  input({ customerId: hansen, language: 'de', paymentTermsDays: 14, ...over });

/** A draft, a moment after the last one, so the list has an order. */
async function draft(over: Partial<InvoiceInput> = {}, who: Who = 'johan'): Promise<Invoice> {
  t.clock.now += 1;
  const res = await post('/invoices', input(over), who);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Invoice>();
}
/** Stands for what nobody's review ever showed. */
const nothingSeen = '0'.repeat(64);
/** Issues what the review shows now, unless `over` says what was seen instead. */
async function issue(invoice: Invoice, over: object = {}, who: Who = 'johan') {
  const shown = await request('GET', `/invoices/${invoice.id}/review`, who);
  const { printed = nothingSeen } = shown.json<Partial<InvoiceReview>>();
  const seen = { updatedAt: invoice.updatedAt, printed, confirmed: null, ...over };
  return post(`/invoices/${invoice.id}/issue`, seen, who);
}
async function issued(over: Partial<InvoiceInput> = {}, who: Who = 'johan'): Promise<Invoice> {
  const res = await issue(await draft(over, who), {}, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Invoice>();
}
async function review(id: string, who: Who = 'johan'): Promise<InvoiceReview> {
  const res = await request('GET', `/invoices/${id}/review`, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<InvoiceReview>();
}
const everything = { search: '', status: null, customerId: null, year: null, page: 1 };
const search = async (over: Partial<InvoiceSearch> = {}, who: Who = 'johan') => {
  const res = await post('/invoices/search', { ...everything, ...over }, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<InvoicePage>();
};
const numbersIn = (page: InvoicePage) => page.items.map((item) => item.number);
const counters = () =>
  t.db
    .select({ year: documentCounters.year, last: documentCounters.last })
    .from(documentCounters)
    .where(eq(documentCounters.kind, 'invoice'))
    .orderBy(asc(documentCounters.year));

/** The same details as `input`, for a quote. */
function quoteInput(): object {
  const { customerId, lines, reference, text, language } = input();
  return { customerId, lines, reference, text, language, validUntil: '2027-02-12' };
}

/** A quote the customer said yes to. */
async function accepted(over: object = {}): Promise<Quote> {
  const made = await post('/quotes', { ...quoteInput(), ...over });
  expect(made.statusCode, made.body).toBe(201);
  const quote = made.json<Quote>();
  const total = quote.totals?.total ?? 0;
  await post(`/quotes/${quote.id}/send`, { updatedAt: quote.updatedAt, total });
  const res = await post(`/quotes/${quote.id}/answer`, { from: 'sent', to: 'accepted' });
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Quote>();
}
const quoteNow = async (id: string) =>
  (await request('GET', `/quotes/${id}`, 'johan')).json<Quote>();

beforeAll(async () => {
  app = await createSalesApp();
  ({ t } = app);
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  ({ lindholm, hansen } = await app.startOver());
});

describe('who may use invoices (ADM-1)', () => {
  it('is Owners and Managers, on every route', async () => {
    const invoice = await draft();
    const quote = await accepted();
    const { id } = invoice;
    const routes = [
      ['POST', '/invoices/search', everything],
      ['GET', `/invoices/${id}`, undefined],
      ['GET', `/invoices/${id}/review`, undefined],
      ['POST', '/invoices', input()],
      ['PUT', `/invoices/${id}`, { ...input(), updatedAt: invoice.updatedAt }],
      ['POST', `/invoices/${id}/copy`, undefined],
      [
        'POST',
        `/invoices/${id}/issue`,
        { updatedAt: invoice.updatedAt, printed: nothingSeen, confirmed: null },
      ],
      ['POST', `/quotes/${quote.id}/invoice`, undefined],
      ['DELETE', `/invoices/${id}`, undefined],
    ] as const;
    for (const [method, path, payload] of routes) {
      const res = await request(method, path, 'layla', payload);
      expect(refusal(res), `${method} ${path}`).toEqual([403, 'FORBIDDEN']);
    }
    expect((await get(id)).json()).toEqual(invoice);
    expect(await t.db.$count(invoices)).toBe(1);
    for (const who of ['astrid', 'johan'] as const) {
      for (const [method, path, payload] of routes.slice(0, 4)) {
        const res = await request(method, path, who, payload);
        expect(res.statusCode, `${who} ${method} ${path}`).toBeLessThan(300);
      }
    }
  });

  it('refuses every change without the CSRF token (SES-3)', async () => {
    const invoice = await draft();
    const quote = await accepted();
    const base = `/api/c/${swedish}`;
    const { updatedAt } = invoice;
    for (const [method, path, payload] of [
      ['POST', '/invoices', input()],
      ['PUT', `/invoices/${invoice.id}`, { ...input(), updatedAt }],
      ['DELETE', `/invoices/${invoice.id}`, undefined],
      [
        'POST',
        `/invoices/${invoice.id}/issue`,
        { updatedAt, printed: nothingSeen, confirmed: null },
      ],
      ['POST', `/invoices/${invoice.id}/copy`, undefined],
      ['POST', `/quotes/${quote.id}/invoice`, undefined],
    ] as const) {
      const res = await t.app.inject({
        method,
        url: base + path,
        remoteAddress: '10.43.0.9',
        headers: { cookie: app.session.johan, origin: 'https://evil.example' },
        ...(payload === undefined ? {} : { payload }),
      });
      expect(res.statusCode, `${method} ${path}`).toBe(403);
    }
    expect((await get(invoice.id)).json()).toEqual(invoice);
    expect(await t.db.$count(invoices)).toBe(1);
  });
});

describe('a draft', () => {
  it('is kept as typed, with its totals worked out by the server', async () => {
    const invoice = await draft({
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
      text: 'Tack\nför förtroendet.',
    });
    expect(invoice).toMatchObject({
      status: 'draft',
      number: null,
      customer: { id: lindholm, name: 'Lindholm Bygg AB', archived: false },
      quote: null,
      supplyFrom: '2027-01-11',
      supplyTo: '2027-01-12',
      paymentTermsDays: 30,
      reference: 'Projekt Villa 12',
      text: 'Tack\nför förtroendet.',
      issuedOn: null,
      dueOn: null,
      seller: { name: 'Nordvik & Lund AB', bank: { bankgiro: '991-2346', iban: null } },
      buyer: { name: 'Lindholm Bygg AB', street: 'Kajgatan 4', country: 'SE' },
      totals: {
        perRate: [
          { basisPoints: 2500, net: 762_400, vat: 190_600 },
          { basisPoints: 1200, net: 43_650, vat: 5238 },
        ],
        net: 806_050,
        vat: 195_838,
        total: 1_001_888,
      },
      missing: { invoice: [], company: [] },
      confirmed: null,
      createdBy: 'Johan Ek',
      issuedBy: null,
    });
    // Nothing worked out is stored until it's issued.
    const [row] = await t.db.select().from(invoices);
    expect(row).toMatchObject({ number: null, seller: null, total: null, keepUntil: null });
  });

  it('stores script, formulas and SQL as plain text, and finds it (INP-2, INP-3)', async () => {
    const reference = `' OR 1=1 --`;
    const text = `=1+1\n'); DROP TABLE invoices; --`;
    const lines = [line({ description: '<img src=x onerror=alert(1)>' })];
    const { id } = await draft({ reference, text, lines });
    await draft({ reference: 'Projekt Villa 12' });
    expect((await get(id)).json()).toMatchObject({ reference, text, lines });
    expect((await search({ search: reference })).items.map((item) => item.id)).toEqual([id]);
  });

  it('may be incomplete, and says what’s missing before it can be issued', async () => {
    const invoice = await draft({ customerId: null, lines: [], supplyFrom: null, supplyTo: null });
    expect(invoice).toMatchObject({
      customer: null,
      buyer: null,
      missing: { invoice: ['customer', 'supply', 'lines'], company: [] },
    });
  });

  it.each([
    ['a total', { total: 1 }],
    ['a number', { number: 'F-2027-0001' }],
    ['an issue date', { issuedOn: '2026-12-31' }],
    ['a due date', { dueOn: '2027-12-31' }],
    ['the quote it’s from', { quoteId: randomUUID() }],
    ['a VAT percentage', { lines: [{ ...line(), basisPoints: 0 }] }],
    ['a net amount', { lines: [{ ...line(), net: 1 }] }],
    ['a period that ends before it starts', { supplyFrom: '2027-01-13' }],
    ['121 days to pay', { paymentTermsDays: 121 }],
    ['101 lines', { lines: Array.from({ length: 101 }, () => line()) }],
  ])('refuses %s from the browser (INP-4)', async (_name, over) => {
    const res = await post('/invoices', { ...input(), ...over });
    expect(refusal(res)).toEqual([422, 'VALIDATION_FAILED']);
    expect(await t.db.$count(invoices)).toBe(0);
  });

  it('refuses a customer who isn’t the company’s, is archived or doesn’t exist', async () => {
    const archived = await addCustomer(swedish, 'Gamla Kunden AB', { archivedAt: new Date(now) });
    for (const customerId of [hansen, archived, randomUUID()]) {
      const res = await post('/invoices', input({ customerId }));
      expect([res.statusCode, errorOf(res).fields]).toEqual([
        422,
        { 'body.customerId': 'cannot_be_chosen' },
      ]);
    }
  });

  it('refuses a rate the country never had', async () => {
    const lines = [line({ vatRate: 'food' })];
    const res = await post('/invoices', germanInput({ lines }), 'katrin');
    expect([res.statusCode, errorOf(res).fields]).toEqual([
      422,
      { 'body.lines': 'cannot_be_chosen' },
    ]);
    expect((await post('/invoices', input({ lines }))).statusCode).toBe(201);
  });

  it('is changed as a whole, and not over someone else’s change', async () => {
    const invoice = await draft({ lines: [line(), line({ description: 'Resa' })] });
    await setClock(now + 60_000);
    const saves = await Promise.all(
      ['Ett', 'Två'].map((reference) =>
        put(invoice.id, {
          ...input({ reference, lines: [line({ description: 'Montage' })], paymentTermsDays: 10 }),
          updatedAt: invoice.updatedAt,
        }),
      ),
    );
    expect(saves.map((res) => res.statusCode).sort()).toEqual([200, 409]);
    const refused = saves.find((res) => res.statusCode === 409);
    expect(refused === undefined ? null : errorOf(refused).code).toBe('CHANGED_MEANWHILE');
    const saved = (await get(invoice.id)).json<Invoice>();
    expect(saved.lines.map((one) => one.description)).toEqual(['Montage']);
    expect(saved.paymentTermsDays).toBe(10);
    expect(saved.updatedAt > invoice.updatedAt).toBe(true);
    expect(await t.db.$count(invoiceLines)).toBe(1);
  });

  it('can be deleted, with its lines', async () => {
    const invoice = await draft();
    expect((await remove(invoice.id)).statusCode).toBe(204);
    expect((await get(invoice.id)).statusCode).toBe(404);
    expect((await remove(invoice.id)).statusCode).toBe(404);
    expect(await t.db.$count(invoiceLines)).toBe(0);
  });
});

describe('issuing (§5)', () => {
  it('gives it its number, today’s date and its due date, and stores the server’s totals', async () => {
    const invoice = await issued({
      lines: [
        line(),
        line({ quantity: 1000, unit: 'piece', unitPrice: 124_900 }),
        line({ quantity: 3000, unit: 'piece', unitPrice: 14_550, vatRate: 'reduced' }),
      ],
    });
    expect(invoice).toMatchObject({
      status: 'open',
      number: 'F-2027-0001',
      issuedOn: today,
      dueOn: '2027-02-12',
      issuedBy: 'Johan Ek',
      notes: [expect.stringContaining('F-skatt')],
      seller: {
        name: 'Nordvik & Lund AB',
        taxNumber: '559123-4561',
        vatNumber: 'SE559123456101',
        register: { seat: 'Stockholm', court: null },
        bank: { bankgiro: '991-2346', plusgiro: null, iban: null, bic: null },
      },
      totals: { net: 806_050, vat: 195_838, total: 1_001_888 },
      missing: { invoice: [], company: [] },
    });
    const [row] = await t.db.select().from(invoices);
    // To the end of the eighth year after this one (§11).
    expect(row).toMatchObject({ total: 1_001_888, keepUntil: '2035-12-31', confirmed: null });
    const stored = await t.db.select().from(invoiceLines).orderBy(asc(invoiceLines.position));
    expect(stored.map(({ basisPoints, net }) => [basisPoints, net])).toEqual([
      [2500, 637_500],
      [2500, 124_900],
      [1200, 43_650],
    ]);
  });

  it('works the German example out to the cent, with the GmbH’s register details', async () => {
    const lines = [
      line({ unitPrice: 8500 }),
      line({ quantity: 1000, unitPrice: 12_490 }),
      line({ quantity: 3000, unitPrice: 1455, vatRate: 'reduced' }),
    ];
    const invoice = await draft(germanInput({ lines }), 'katrin');
    const res = await issue(invoice, { confirmed: 'e-invoice' }, 'katrin');
    expect(res.json()).toMatchObject({
      number: 'RE-2027-0001',
      dueOn: '2027-01-27',
      totals: { net: 80_605, vat: 14_792, total: 95_397 },
      seller: {
        taxNumber: '21/815/08150',
        register: { court: 'Amtsgericht Köln', number: 'HRB 12345', directors: ['Greta Bergmann'] },
        bank: { iban: 'DE89370400440532013000' },
      },
    });
  });

  it('has no VAT with the small-business exemption, and says why', async () => {
    await setProfile(swedish, { smallBusinessExempt: true, vatNumber: null });
    const invoice = await issued();
    expect(invoice).toMatchObject({
      smallBusinessExempt: true,
      totals: { net: 637_500, vat: 0, total: 637_500 },
      seller: { vatNumber: null },
      notes: [expect.stringContaining('undantagen från momsplikt'), expect.any(String)],
    });
    expect(invoice.lines[0]).toMatchObject({ vatRate: null, basisPoints: 0 });
    await setProfile(swedish, { smallBusinessExempt: false });
    expect((await get(invoice.id)).json()).toEqual(invoice);
  });

  it.each<[string, Partial<InvoiceInput>, string]>([
    ['a customer', { customerId: null }, 'invoice.customer'],
    ['the day it was done', { supplyFrom: null, supplyTo: null }, 'invoice.supply'],
    ['the last day, too', { supplyTo: null }, 'invoice.supply'],
    ['a last day that has come', { supplyTo: '2027-01-14' }, 'invoice.supplyAhead'],
    [
      'a day whose VAT rates are known',
      { supplyFrom: '2023-06-30', supplyTo: '2023-06-30' },
      'invoice.supplyTooEarly',
    ],
    [
      'a period with one rate',
      { supplyFrom: '2026-03-31', supplyTo: '2026-04-01', lines: [line({ vatRate: 'food' })] },
      'invoice.rateChanged',
    ],
    ['a line', { lines: [] }, 'invoice.lines'],
    ['a rate on every line', { lines: [line({ vatRate: null })] }, 'invoice.vatRates'],
    ['something to pay', { lines: [line({ unitPrice: 0 })] }, 'invoice.total'],
    [
      'no rate below zero',
      { lines: [line(), line({ unitPrice: -1, vatRate: 'reduced' })] },
      'invoice.rateBelowZero',
    ],
  ])('needs %s', async (_name, over, field) => {
    const invoice = await draft(over);
    expect(missingIn(await issue(invoice))).toEqual([field]);
    expect((await get(invoice.id)).json()).toEqual(invoice);
    expect((await review(invoice.id)).invoice).toEqual(invoice);
    expect(await counters()).toEqual([]);
  });

  it.each([
    ['street', 'invoice.customerStreet'],
    ['postalCode', 'invoice.customerPostalCode'],
    ['city', 'invoice.customerCity'],
  ])('needs the buyer’s %s', async (column, field) => {
    await setCustomer(lindholm, { [column]: null });
    expect(missingIn(await issue(await draft()))).toEqual([field]);
  });

  it('isn’t possible to an archived customer', async () => {
    const invoice = await draft();
    await setCustomer(lindholm, { archivedAt: new Date(now) });
    expect(missingIn(await issue(invoice))).toEqual(['invoice.customerArchived']);
  });

  it.each([
    [swedish, 'street', 'street'],
    [swedish, 'postalCode', 'postalCode'],
    [swedish, 'city', 'city'],
    [swedish, 'taxNumber', 'taxNumber'],
    [swedish, 'vatNumber', 'vatNumber'],
    [swedish, 'aktiebolag', 'aktiebolag'],
    [swedish, 'seat', 'seat'],
    [swedish, 'bankgiro', 'bankAccount'],
    [german, 'taxNumber', 'taxIds'],
    [german, 'state', 'state'],
    [german, 'legalForm', 'legalForm'],
    [german, 'seat', 'seat'],
    [german, 'registerCourt', 'registerCourt'],
    [german, 'registerNumber', 'registerNumber'],
    [german, 'directors', 'directors'],
    [german, 'iban', 'iban'],
  ] as const)('at %s needs the company’s %s', async (workspace, column, field) => {
    await setProfile(workspace, { [column]: column === 'directors' ? [] : null });
    const [who, over] =
      workspace === german ? (['katrin', germanInput()] as const) : (['johan', {}] as const);
    const invoice = await draft(over, who);
    expect(invoice.missing).toEqual({ invoice: [], company: [field] });
    const res = await issue(invoice, { confirmed: who === 'katrin' ? 'e-invoice' : null }, who);
    expect(missingIn(res)).toEqual([`company.${field}`]);
  });

  it('happens only for the version the person saw', async () => {
    const invoice = await draft();
    const older = new Date(now - 1).toISOString();
    expect(refusal(await issue(invoice, { updatedAt: older }))).toEqual([409, 'CHANGED_MEANWHILE']);
    const theirs = { printed: nothingSeen };
    expect(refusal(await issue(invoice, theirs))).toEqual([409, 'CHANGED_MEANWHILE']);
    expect(await counters()).toEqual([]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['the bank account', () => app.setBank(swedish, { bankgiro: '5050-1055' })],
    ['the company’s address', () => setProfile(swedish, { street: 'Nya vägen 1' })],
    ['the exemption from VAT', () => setProfile(swedish, { smallBusinessExempt: true })],
    ['a note', () => setProfile(swedish, { fSkatt: false })],
    ['the buyer’s address', () => setCustomer(lindholm, { street: 'Kajgatan 5' })],
  ])('prints nothing the person didn’t see: %s changed since the review', async (_name, change) => {
    const invoice = await draft();
    const { printed } = await review(invoice.id);
    await change();
    expect(refusal(await issue(invoice, { printed }))).toEqual([409, 'CHANGED_MEANWHILE']);
    expect(await counters()).toEqual([]);
    // Seen again, it goes out as it is now.
    expect((await issue(invoice)).statusCode).toBe(200);
  });

  it('is written to the security log once, with who, when and which, and no more (LOG-1, LOG-2)', async () => {
    const invoice = await draft();
    const events = await t.storedDuring('invoice_issued', async () => {
      await issue(invoice, { printed: nothingSeen });
      await issue(invoice);
      await issue(invoice);
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      outcome: 'succeeded',
      userId: app.people.johan.id,
      companyId: app.companyIds[swedish],
      details: { documentId: invoice.id },
    });
  });

  it('locks it: no route changes it any more', async () => {
    const invoice = await issued();
    const attempts = [
      await put(invoice.id, { ...input({ reference: 'Ny' }), updatedAt: invoice.updatedAt }),
      await remove(invoice.id),
      await issue(invoice),
      await request('GET', `/invoices/${invoice.id}/review`, 'johan'),
    ];
    expect(attempts.map(refusal)).toEqual(attempts.map(() => [409, 'ALREADY_ISSUED']));
    expect((await get(invoice.id)).json()).toEqual(invoice);
  });

  it('keeps what it printed when the company and the customer change, or are deleted (§8)', async () => {
    const invoice = await issued();
    const moved = { ...swedishDetails, name: 'Nordvik AB', street: 'Nya vägen 1', fSkatt: false };
    expect((await request('PUT', '/company', 'astrid', moved)).statusCode).toBe(200);
    await setCustomer(lindholm, { name: 'Lindholm & Son AB', city: 'Lund' });
    expect((await get(invoice.id)).json()).toEqual({
      ...invoice,
      customer: { ...invoice.customer, name: 'Lindholm & Son AB' },
    });
    await t.db.delete(customers).where(eq(customers.id, lindholm));
    expect((await get(invoice.id)).json()).toEqual({ ...invoice, customer: null });
    await request('PUT', '/company', 'astrid', swedishDetails);
  });

  it('keeps the seller’s details sealed, and the buyer’s name and address only (DB-3, DB-5)', async () => {
    await issued();
    const [row] = await t.db.select().from(invoices);
    const stored = JSON.stringify(row);
    for (const secret of ['559123', '991-2346', 'Eva Berg', 'eva@']) {
      expect(stored, secret).not.toContain(secret);
    }
    expect([row?.buyerName, row?.buyerAddress]).toEqual([
      'Lindholm Bygg AB',
      { street: 'Kajgatan 4', street2: null, postalCode: '211 19', city: 'Malmö', country: 'SE' },
    ]);
  });
});

describe('the VAT rate (§2)', () => {
  const food = [line({ quantity: 1000, unitPrice: 10_000, vatRate: 'food' })];

  it.each([
    ['2026-03-31', 1200, 11_200],
    ['2026-04-01', 600, 10_600],
  ])('is the one of the last day of supply: food on %s', async (supplyTo, basisPoints, total) => {
    const invoice = await issued({ lines: food, supplyFrom: supplyTo, supplyTo });
    expect(invoice.lines[0]?.basisPoints).toBe(basisPoints);
    expect(invoice.totals?.total).toBe(total);
    expect((await search()).items[0]?.total).toBe(total);
  });

  it('can’t change within the period, and the review says when it did', async () => {
    const invoice = await draft({ lines: food, supplyFrom: '2026-03-20', supplyTo: '2026-04-10' });
    expect(invoice).toMatchObject({
      missing: { invoice: ['rateChanged'] },
      rateChangesOn: '2026-04-01',
    });
    // Another rate on the same invoice stayed as it was.
    const other = await draft({ supplyFrom: '2026-03-20', supplyTo: '2026-04-10' });
    expect(other).toMatchObject({ missing: { invoice: [] }, rateChangesOn: null });
  });

  it('is today’s in a draft that doesn’t say when it was done', async () => {
    const invoice = await draft({ lines: food, supplyFrom: null, supplyTo: null });
    expect(invoice.lines[0]?.basisPoints).toBe(600);
  });
});

describe('the review (§5, §10)', () => {
  it('says when it’s issued and due if it goes out now', async () => {
    const invoice = await draft({ paymentTermsDays: 20 });
    expect(await review(invoice.id)).toEqual({
      invoice,
      printed: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
      today,
      dueOn: '2027-02-02',
      confirm: null,
      eInvoice: null,
      overLimit: null,
    });
    expect((await request('GET', `/invoices/${randomUUID()}/review`, 'johan')).statusCode).toBe(
      404,
    );
  });

  it('asks about the VAT for a buyer in another country, and keeps the answer', async () => {
    await setCustomer(lindholm, { country: 'DK' });
    const invoice = await draft();
    expect((await review(invoice.id)).confirm).toBe('foreign-vat');
    for (const confirmed of [null, 'e-invoice']) {
      const res = await issue(invoice, { confirmed });
      expect(refusal(res)).toEqual([422, 'CONFIRMATION_NEEDED']);
    }
    expect(await counters()).toEqual([]);
    const done = (await issue(invoice, { confirmed: 'foreign-vat' })).json<Invoice>();
    expect(done).toMatchObject({ number: 'F-2027-0001', confirmed: 'foreign-vat' });
  });

  it('keeps no answer to a question nobody asked', async () => {
    const res = await issue(await draft(), { confirmed: 'foreign-vat' });
    expect(res.json<Invoice>()).toMatchObject({ status: 'open', confirmed: null });
  });

  it('tells a German company about e-invoices, and asks once a PDF isn’t enough', async () => {
    // In 2027, only small sellers may still send a PDF for what's done this year.
    const invoice = await draft(germanInput(), 'katrin');
    expect(await review(invoice.id, 'katrin')).toMatchObject({
      confirm: 'e-invoice',
      eInvoice: { pdf: 'small-sellers', allowedUntil: '2026-12-31' },
    });
    expect(refusal(await issue(invoice, {}, 'katrin'))).toEqual([422, 'CONFIRMATION_NEEDED']);
    const done = await issue(invoice, { confirmed: 'e-invoice' }, 'katrin');
    expect(done.json()).toMatchObject({ number: 'RE-2027-0001', confirmed: 'e-invoice' });
    // It goes by the day of supply: nobody may send a PDF now for what was done last year.
    const late = await draft(
      germanInput({ supplyFrom: '2026-12-30', supplyTo: '2026-12-31' }),
      'katrin',
    );
    expect(await review(late.id, 'katrin')).toMatchObject({
      confirm: 'e-invoice',
      eInvoice: { pdf: 'no-longer' },
    });
    // Up to €250, any kind of invoice will do.
    const small = await draft(
      germanInput({ lines: [line({ quantity: 1000, unitPrice: 21_008 })] }),
      'katrin',
    );
    expect(small.totals?.total).toBe(25_000);
    expect(await review(small.id, 'katrin')).toMatchObject({ confirm: null, eInvoice: null });
    // A private customer never needs one.
    await setCustomer(hansen, { kind: 'person' });
    const again = await draft(germanInput(), 'katrin');
    expect(await review(again.id, 'katrin')).toMatchObject({ confirm: null, eInvoice: null });
  });

  it('warns an exempt company when this year’s invoices pass the limit, and lets it go on', async () => {
    await setProfile(swedish, { smallBusinessExempt: true });
    const worth = (kronor: number) => ({
      lines: [line({ quantity: 1000, unitPrice: kronor * 100 })],
    });
    // Last year's don't count, and neither do drafts.
    await setClock(Date.parse('2026-12-30T09:00:00.000Z'));
    await issued({ ...worth(90_000), supplyFrom: '2026-12-29', supplyTo: '2026-12-29' });
    await setClock(now);
    await issued(worth(80_000));
    await draft(worth(50_000));
    const within = await draft(worth(40_000));
    expect((await review(within.id)).overLimit).toBeNull();
    const past = await draft(worth(40_001));
    expect((await review(past.id)).overLimit).toEqual({ limit: 12_000_000, invoiced: 12_000_100 });
    expect((await issue(past)).statusCode).toBe(200);
  });
});

describe('numbers (§7)', () => {
  it('go to 20 invoices issued at once in a row, without a gap', async () => {
    const drafts = [];
    for (let i = 0; i < 20; i += 1) drafts.push(await draft());
    const results = await Promise.all(drafts.map((invoice) => issue(invoice)));
    expect(results.map((res) => res.statusCode)).toEqual(drafts.map(() => 200));
    const numbers = results.map((res) => res.json<Invoice>().number).sort();
    expect(numbers).toEqual(drafts.map((_, i) => `F-2027-${String(i + 1).padStart(4, '0')}`));
    // It makes 20 PDFs as well, which takes seconds on a busy computer.
  }, 30_000);

  it('give one number when the same invoice is issued twice at once', async () => {
    const invoice = await draft();
    const results = await Promise.all([issue(invoice), issue(invoice), issue(invoice)]);
    expect(results.map((res) => res.statusCode).sort()).toEqual([200, 409, 409]);
    expect(await counters()).toEqual([{ year: 2027, last: 1 }]);
  });

  it('leave no gap when something fails after the number was given', async () => {
    const [one, two] = [await draft(), await draft()];
    /** The company's transactions, whose invoices can't be written. */
    const failing = createInvoices({
      cipher: createFieldCipher(t.config.dataKey),
      names: () => Promise.resolve(new Map()),
      transaction: (companyId, work) =>
        companyTransaction(t.db)(companyId, async (scope, record) => {
          const broken: CompanyScope = {
            ...scope,
            update(table) {
              if ((table as unknown) === invoices) throw new Error('the disk is full');
              return scope.update(table);
            },
          };
          return work(broken, record);
        }),
    });
    const seen = {
      basedOn: new Date(one.updatedAt),
      printed: (await review(one.id)).printed,
      confirmed: null,
      now: new Date(now),
    };
    await expect(
      failing.issue(app.companyIds[swedish], app.people.johan.id, one.id, seen),
    ).rejects.toThrow('the disk is full');
    expect(await counters()).toEqual([]);
    expect((await get(one.id)).json()).toEqual(one);
    expect((await issue(two)).json<Invoice>().number).toBe('F-2027-0001');
    expect((await issue(one)).json<Invoice>().number).toBe('F-2027-0002');
  });

  it('start again each year by the company’s own clock, apart from the quotes’', async () => {
    await issued();
    await accepted();
    // 23:30 on New Year's Eve in London is already 2028 in Stockholm.
    await setClock(Date.parse('2027-12-31T23:30:00.000Z'));
    const invoice = await issued();
    expect([invoice.number, invoice.issuedOn]).toEqual(['F-2028-0001', '2028-01-01']);
    expect(await counters()).toEqual([
      { year: 2027, last: 1 },
      { year: 2028, last: 1 },
    ]);
  });

  it('lock the company’s country with the first invoice, and the format with the first issued', async () => {
    const company = async () => {
      const { countryLocked, numberingLocked, nextNumbers } = (
        await request('GET', '/company', 'astrid')
      ).json<CompanyView>();
      return [countryLocked, numberingLocked, nextNumbers.invoice];
    };
    const open = { quote: false, invoice: false };
    expect(await company()).toEqual([false, open, 'F-2027-0001']);
    const invoice = await draft();
    expect(await company()).toEqual([true, open, 'F-2027-0001']);
    await issue(invoice);
    expect(await company()).toEqual([true, { ...open, invoice: true }, 'F-2027-0002']);
    const other = { ...swedishDetails, invoiceNumbering: 'FAK-{0001}' };
    expect(refusal(await request('PUT', '/company', 'astrid', other))).toEqual([
      409,
      'NUMBERING_LOCKED',
    ]);
  });
});

describe('an invoice from a quote (§3)', () => {
  const invoiceIt = (id: string, who: Who = 'johan') =>
    post(`/quotes/${id}/invoice`, undefined, who);

  it('is a draft with the quote’s customer, lines and texts, and the company’s terms', async () => {
    const quote = await accepted({
      reference: 'Villa 12',
      text: 'Tack!',
      language: 'en',
      lines: [
        line({ description: 'Resa', vatRate: 'exempt', exemptReason: '10 kap. 6 §' }),
        line({ description: 'Rabatt', unitPrice: -5000 }),
        line(),
      ],
    });
    expect(quote.invoice).toBeNull();
    const res = await invoiceIt(quote.id, 'astrid');
    expect(res.statusCode, res.body).toBe(201);
    const invoice = res.json<Invoice>();
    expect(invoice).toMatchObject({
      status: 'draft',
      number: null,
      quote: { id: quote.id, number: 'O-2027-0001' },
      customer: quote.customer,
      reference: 'Villa 12',
      text: 'Tack!',
      language: 'en',
      lines: quote.lines,
      paymentTermsDays: 30,
      supplyFrom: null,
      supplyTo: null,
      missing: { invoice: ['supply'], company: [] },
      createdBy: 'Astrid Lindqvist',
    });
    expect((await quoteNow(quote.id)).invoice).toEqual({ id: invoice.id, number: null });
  });

  it('is made once, however many ask at once, and again when its draft was deleted', async () => {
    const quote = await accepted();
    const both = await Promise.all([invoiceIt(quote.id), invoiceIt(quote.id, 'astrid')]);
    expect(both.map((res) => res.statusCode).sort()).toEqual([201, 409]);
    expect(refusal(await invoiceIt(quote.id))).toEqual([409, 'ALREADY_INVOICED']);
    const [made] = await t.db.select({ id: invoices.id }).from(invoices);
    expect((await remove(made?.id ?? '')).statusCode).toBe(204);
    expect((await invoiceIt(quote.id)).statusCode).toBe(201);
  });

  it('keeps the quote accepted for as long as it’s there', async () => {
    const quote = await accepted();
    const invoice = (await invoiceIt(quote.id)).json<Invoice>();
    const undo = () => post(`/quotes/${quote.id}/answer`, { from: 'accepted', to: 'sent' });
    expect(refusal(await undo())).toEqual([409, 'ALREADY_INVOICED']);
    expect((await quoteNow(quote.id)).status).toBe('accepted');
    await remove(invoice.id);
    expect((await undo()).json<Quote>().status).toBe('sent');
  });

  it('comes from an accepted quote only', async () => {
    const made = await post('/quotes', quoteInput());
    const { id } = made.json<Quote>();
    expect(refusal(await invoiceIt(id))).toEqual([409, 'CHANGED_MEANWHILE']);
    expect(refusal(await invoiceIt(randomUUID()))).toEqual([404, 'NOT_FOUND']);
  });
});

it('copies any invoice to a new draft, for a delivery of its own', async () => {
  const invoice = await issued({ reference: 'Januari', text: 'Tack!', paymentTermsDays: 10 });
  await setClock(now + 30 * day);
  const res = await post(`/invoices/${invoice.id}/copy`, undefined, 'astrid');
  expect(res.statusCode, res.body).toBe(201);
  expect(res.json()).toMatchObject({
    status: 'draft',
    number: null,
    quote: null,
    customer: invoice.customer,
    lines: invoice.lines,
    reference: 'Januari',
    text: 'Tack!',
    paymentTermsDays: 10,
    supplyFrom: null,
    supplyTo: null,
    createdBy: 'Astrid Lindqvist',
    issuedBy: null,
  });
  expect((await post(`/invoices/${randomUUID()}/copy`)).statusCode).toBe(404);
});

describe('the list', () => {
  it('has every invoice, the newest first, with a draft’s total as it is today', async () => {
    const first = await issued();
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
        dueOn: null,
        total: 796_875,
      },
      {
        id: first.id,
        number: 'F-2027-0001',
        status: 'open',
        customerName: 'Lindholm Bygg AB',
        reference: null,
        datedOn: today,
        dueOn: '2027-02-12',
        total: 796_875,
      },
    ]);
  });

  it('shows no total for a draft that comes to more than an invoice can hold', async () => {
    const lines = [line({ quantity: 99_999_999, unitPrice: 999_999_999 })];
    expect(await draft({ lines })).toMatchObject({
      totals: null,
      missing: { invoice: ['total'] },
    });
    expect((await search()).items[0]?.total).toBeNull();
  });

  it('is narrowed by status, with an invoice overdue once its last day has passed', async () => {
    const [soon, later] = [await issued({ paymentTermsDays: 0 }), await issued()];
    await draft();
    expect(numbersIn(await search({ status: 'open' }))).toEqual([later.number, soon.number]);
    // Half past midnight in Stockholm, still the day before in London.
    await setClock(Date.parse('2027-01-13T23:30:00.000Z'));
    for (const [status, numbers] of [
      ['draft', [null]],
      ['open', [later.number]],
      ['overdue', [soon.number]],
    ] as const) {
      const page = await search({ status });
      expect(numbersIn(page)).toEqual(numbers);
      expect(page).toMatchObject({ total: 1, items: [{ status }] });
    }
    expect((await get(soon.id)).json<Invoice>().status).toBe('overdue');
  });

  it('is searched by number, printed name or reference, and narrowed by customer and year', async () => {
    const muller = await addCustomer(swedish, 'Müller & Söner AB', {
      street: 'Storgatan 1',
      postalCode: '222 22',
      city: 'Lund',
    });
    await issued({ reference: 'Villa 100%' });
    await setClock(Date.parse('2028-02-01T09:00:00.000Z'));
    await issued({ customerId: muller });
    await setCustomer(muller, { name: 'Miller AB' });
    expect(numbersIn(await search({ search: '2028-0001' }))).toEqual(['F-2028-0001']);
    expect(numbersIn(await search({ search: 'muller' }))).toEqual(['F-2028-0001']);
    expect(numbersIn(await search({ search: '%' }))).toEqual(['F-2027-0001']);
    expect(numbersIn(await search({ year: 2027 }))).toEqual(['F-2027-0001']);
    expect(await search({ customerId: muller })).toMatchObject({
      items: [{ number: 'F-2028-0001', customerName: 'Müller & Söner AB' }],
      years: { from: 2027, to: 2028 },
      customer: { id: muller, name: 'Miller AB' },
    });
    expect(await search({ customerId: hansen })).toMatchObject({ items: [], customer: null });
  });
});

it('keeps names, texts and amounts out of the logs (LOG-2)', async () => {
  const invoice = await draft({
    lines: [line({ description: 'Hemlig rådgivning', unitPrice: 123_457 })],
    reference: 'Hemlig referens',
    text: 'Hemlig text',
  });
  await search({ search: 'Lindholm' });
  await issue(invoice, { total: 1 });
  expect((await issue(invoice)).statusCode).toBe(200);
  await put(invoice.id, { ...input(), updatedAt: invoice.updatedAt });
  await post(`/invoices/${invoice.id}/copy`);
  await issue(await draft({ customerId: null }));
  const logged =
    t.logText() +
    JSON.stringify([...(await t.stored('access_denied')), ...(await t.stored('invoice_issued'))]);
  for (const secret of [
    'Hemlig',
    'Lindholm',
    'Kajgatan',
    '123457',
    '925928',
    '559123',
    '991-2346',
    'F-2027',
  ]) {
    expect(logged, secret).not.toContain(secret);
  }
});
