// Invoices in exports, deletions and the nightly job, against the test database (SPEC-sales §11, §12,
// SPEC-privacy §5 to §7 and §10, T43): what the company's, a customer's and a person's file hold, that
// an issued invoice outlives its customer and its maker unchanged, what the Owner is told before that,
// and that it goes the day after its last one. Everyone here is made up.
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { asc, eq, inArray } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { unzip } from '../../../../tests/fixtures/unzip.ts';
import type { IdentityApp } from '../../../../tests/setup/identity-app.ts';
import { readPdf } from '../../../../tests/setup/read-pdf.ts';
import {
  createSalesApp,
  german as germanCompany,
  line,
  now,
  swedish,
  today,
  type SalesApp,
  type Who,
} from '../../../../tests/setup/sales-app.ts';
import type { Invoice, InvoiceInput, InvoiceReview } from '../../../shared/sales/invoice.ts';
import type { Quote } from '../../../shared/sales/quote.ts';
import {
  documentCounters,
  invoiceLines,
  invoices,
  memberships,
  quoteLines,
  quotes,
  sessions,
} from '../../db/schema/index.ts';
import { deleteExpiredDocuments } from './retention.ts';

let app: SalesApp;
let t: IdentityApp;
let lindholm: string;
let hansen: string;

beforeAll(async () => {
  app = await createSalesApp();
  ({ t } = app);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await rm(join(t.config.storageDir, 'uploads'), { recursive: true, force: true });
  ({ lindholm, hansen } = await app.startOver());
  await t.reauthenticate(swedish, app.session.astrid, app.people.astrid);
});

const post = (path: string, payload?: object, who: Who = 'astrid') =>
  app.request('POST', path, who, payload);
const get = (path: string) => app.request('GET', path, 'astrid');

async function draft(over: Partial<InvoiceInput> = {}, who: Who = 'astrid'): Promise<Invoice> {
  t.clock.now += 1000;
  const details: InvoiceInput = {
    customerId: lindholm,
    lines: [line()],
    supplyFrom: '2027-01-11',
    supplyTo: '2027-01-12',
    paymentTermsDays: 30,
    reference: null,
    text: null,
    language: 'sv',
    ...over,
  };
  const res = await post('/invoices', details, who);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Invoice>();
}
async function issue(invoice: Invoice, who: Who = 'astrid', confirmed: string | null = null) {
  const shown = await app.request('GET', `/invoices/${invoice.id}/review`, who);
  const { printed } = shown.json<InvoiceReview>();
  const seen = { updatedAt: invoice.updatedAt, printed, confirmed };
  const res = await post(`/invoices/${invoice.id}/issue`, seen, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Invoice>();
}
async function pay({ id, updatedAt }: Invoice, paidOn: string, who: Who = 'johan') {
  const res = await post(`/invoices/${id}/payment`, { paidOn, updatedAt }, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Invoice>();
}
async function cancel({ id, updatedAt }: Invoice): Promise<Invoice> {
  // Exports list the oldest first, so the cancellation is a moment younger, as it always is.
  t.clock.now += 1000;
  // As if the Owner had just confirmed a code: the clock may have moved since `beforeEach`.
  await t.db.update(sessions).set({ reauthenticatedAt: new Date(t.clock.now) });
  const res = await post(`/invoices/${id}/cancel`, { updatedAt });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Invoice>();
}
/** An invoice that was paid and then cancelled, and the cancellation, which was repaid. */
async function cancelledAndRepaid(): Promise<[Invoice, Invoice]> {
  const original = await pay(await issue(await draft()), '2027-01-12');
  return [original, await pay(await cancel(original), today)];
}
const memberIdOf = async (who: Who) =>
  (
    await t.db
      .select({ id: memberships.id })
      .from(memberships)
      .where(eq(memberships.userId, app.people[who].id))
  )[0]?.id ?? '';

async function exportOf(payload: object): Promise<LightMyRequestResponse> {
  const res = await post('/privacy/export', { language: 'sv', ...payload });
  expect(res.statusCode).toBe(200);
  return res;
}
const fileOf = (res: LightMyRequestResponse, name: string) =>
  unzip(res.rawPayload).get(name)?.data.toString('utf8') ?? '';
const everythingIn = (res: LightMyRequestResponse) =>
  [...unzip(res.rawPayload).values()].map(({ data }) => data.toString('utf8')).join('\n');
const rowOf = async (id: string) =>
  (await t.db.select().from(invoices).where(eq(invoices.id, id)))[0];
const quoteRow = async (id: string) =>
  (await t.db.select().from(quotes).where(eq(quotes.id, id)))[0];
/** Where the Swedish company's PDFs are. */
const salesFolder = () => join(t.config.storageDir, 'uploads', 'sales', app.companyIds[swedish]);
/** A quote for Lindholm that was sent: its ID. */
async function sentQuote(): Promise<string> {
  const details = {
    customerId: lindholm,
    lines: [line()],
    validUntil: '2027-02-12',
    reference: null,
    text: null,
    language: 'sv',
  };
  const { id, updatedAt, totals } = (await post('/quotes', details)).json<Quote>();
  const res = await post(`/quotes/${id}/send`, { updatedAt, total: totals?.total });
  expect(res.statusCode, res.body).toBe(200);
  return id;
}

describe('exports (§12)', () => {
  it('the company’s has every invoice, its lines and what it printed, decrypted', async () => {
    const lines = [line(), line({ description: 'Rabatt', quantity: 1000, unitPrice: -5000 })];
    const issued = await issue(await draft({ reference: '=1+1', lines }, 'johan'));
    const open = await draft({ customerId: null, supplyFrom: null, supplyTo: null, lines: [] });
    const res = await exportOf({ scope: 'company' });
    expect(JSON.parse(fileOf(res, 'sales/invoices.json'))).toMatchObject({
      invoices: [
        {
          id: issued.id,
          number: 'F-2027-0001',
          customerId: lindholm,
          quoteId: null,
          datedOn: today,
          dueOn: '2027-02-12',
          supplyFrom: '2027-01-11',
          supplyTo: '2027-01-12',
          paymentTermsDays: 30,
          keepUntil: '2035-12-31',
          confirmed: null,
          reference: '=1+1',
          seller: {
            name: 'Nordvik & Lund AB',
            taxNumber: '559123-4561',
            bank: { bankgiro: '991-2346' },
          },
          buyer: { name: 'Lindholm Bygg AB', city: 'Malmö' },
          net: 632_500,
          vat: 158_125,
          total: 790_625,
          createdByMemberId: app.people.johan.id,
          issuedByMemberId: app.people.astrid.id,
          pdf: 'files/sales/invoices/Faktura-F-2027-0001.pdf',
          lines: [{ description: 'Konsulttimmar', net: 637_500 }, { net: -5000 }],
        },
        { id: open.id, number: null, seller: null, buyer: null, total: null, pdf: null, lines: [] },
      ],
    });
    // The PDF itself (T44), the same one the page downloads.
    const inZip = unzip(res.rawPayload).get('files/sales/invoices/Faktura-F-2027-0001.pdf');
    const opened = await get(`/invoices/${issued.id}/pdf`);
    expect(inZip?.data.equals(opened.rawPayload)).toBe(true);
    const rows = fileOf(res, 'sales/invoices.csv').split('\r\n');
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatch(/^\uFEFFid,kind,number,customer_id,quote_id,/);
    expect(rows[1]).toContain(`${issued.id},invoice,F-2027-0001,${lindholm},,${today},2027-02-12,`);
    // The reference would run as a formula in a spreadsheet, so it's defused.
    expect(rows[1]).toContain(`,'=1+1,`);
    expect(rows[1]).toContain('991-2346');
    // As many names as there are values, so nothing is under the wrong name.
    expect(rows[2]?.split(',')).toHaveLength(rows[0]?.split(',').length ?? 0);
    expect(fileOf(res, 'sales/invoice-lines.csv')).toBe(
      '\uFEFFinvoice_id,position,description,quantity,unit,unit_price,vat_rate,exempt_reason,basis_points,net\r\n' +
        `${issued.id},0,Konsulttimmar,7500,hour,85000,standard,,2500,637500\r\n` +
        `${issued.id},1,Rabatt,1000,hour,-5000,standard,,2500,-5000\r\n`,
    );
  });

  it('say what was paid, what was cancelled by which, and when it was repaid (T45)', async () => {
    const [original, cancellation] = await cancelledAndRepaid();
    const cancels = {
      cancelsInvoiceId: original.id,
      cancelsNumber: 'F-2027-0001',
      cancelsDatedOn: today,
    };
    const none = { cancelsInvoiceId: null, cancelsNumber: null, cancelsDatedOn: null };
    const expected = [
      { id: original.id, kind: 'invoice', paidOn: '2027-01-12', repaidOn: null, ...none },
      { id: cancellation.id, kind: 'cancellation', paidOn: null, repaidOn: today, ...cancels },
    ];
    const [company, customer] = [
      await exportOf({ scope: 'company' }),
      await exportOf({ scope: 'customer', customerId: lindholm }),
    ];
    const invoicesIn = (res: typeof company) =>
      (JSON.parse(fileOf(res, 'sales/invoices.json')) as { invoices: unknown[] }).invoices;
    expect(invoicesIn(company)).toMatchObject([
      { ...expected[0], paidByMemberId: app.people.johan.id },
      { ...expected[1], paidByMemberId: app.people.johan.id },
    ]);
    expect(invoicesIn(customer)).toMatchObject(expected);
    expect(everythingIn(customer)).not.toContain(app.people.johan.id);
    const rows = fileOf(company, 'sales/invoices.csv').split('\r\n');
    expect(rows[2]).toContain(
      `${cancellation.id},cancellation,F-2027-0002,${lindholm},,${today},,,${today},${original.id},F-2027-0001,${today},`,
    );
    const pdfs = ['Faktura-F-2027-0001.pdf', 'Kreditfaktura-F-2027-0002.pdf'];
    for (const res of [company, customer]) {
      expect([...unzip(res.rawPayload).keys()].filter((name) => name.endsWith('.pdf'))).toEqual(
        pdfs.map((name) => `files/sales/invoices/${name}`),
      );
    }
  });

  it('a customer’s has the invoices for them and nobody else’s, without the staff', async () => {
    const other = await app.addCustomer(swedish, 'Omar Haddadi', {
      street: 'Storgatan 1',
      postalCode: '222 22',
      city: 'Lund',
    });
    const issued = await issue(await draft({ text: 'Tack för idag.' }, 'johan'), 'johan');
    const open = await draft({ reference: 'Hyllan' });
    await issue(await draft({ customerId: other, text: 'Bara för Omar.' }));
    const res = await exportOf({ scope: 'customer', customerId: lindholm });
    const { invoices: found } = JSON.parse(fileOf(res, 'sales/invoices.json')) as {
      invoices: Record<string, unknown>[];
    };
    expect(found).toMatchObject([
      {
        id: issued.id,
        number: 'F-2027-0001',
        dueOn: '2027-02-12',
        text: 'Tack för idag.',
        buyer: { name: 'Lindholm Bygg AB' },
        total: 796_875,
        lines: [{ description: 'Konsulttimmar', net: 637_500 }],
      },
      { id: open.id, number: null, reference: 'Hyllan' },
    ]);
    const all = everythingIn(res);
    for (const text of ['Omar', app.people.johan.id, 'Johan Ek', '991-2346']) {
      expect(all, text).not.toContain(text);
    }
    // Their own PDF, and no other's.
    const pdf = 'files/sales/invoices/Faktura-F-2027-0001.pdf';
    expect(found.map((one) => one.pdf)).toEqual([pdf, null]);
    expect([...unzip(res.rawPayload).keys()].filter((name) => name.endsWith('.pdf'))).toEqual([
      pdf,
    ]);
    expect(readPdf(unzip(res.rawPayload).get(pdf)?.data ?? Buffer.alloc(0)).text).toContain(
      'Lindholm Bygg AB',
    );
  });

  it('makes a PDF there was none of yet, and does without one whose file is damaged (§9)', async () => {
    const [lost, changed] = [await issue(await draft()), await issue(await draft())];
    await rm(join(salesFolder(), (await rowOf(lost.id))?.pdfFile ?? ''));
    await writeFile(
      join(salesFolder(), (await rowOf(changed.id))?.pdfFile ?? ''),
      'something else',
    );
    // One that was never made, as after a full disk. The database keeps an issued one as it is.
    const quote = await sentQuote();
    await t.db.update(quotes).set({ pdfFile: null, pdfSha256: null }).where(eq(quotes.id, quote));

    const res = await exportOf({ scope: 'company' });
    const names = [...unzip(res.rawPayload).keys()].filter((name) => name.endsWith('.pdf'));
    expect(names).toEqual(['files/sales/quotes/Offert-O-2027-0001.pdf']);
    const { invoices: found } = JSON.parse(fileOf(res, 'sales/invoices.json')) as {
      invoices: { id: string; pdf: string | null; total: number }[];
    };
    expect(found.map(({ id, pdf, total }) => [id, pdf, total])).toEqual(
      [lost, changed].map(({ id }) => [id, null, 796_875]),
    );
    expect((await quoteRow(quote))?.pdfFile).toMatch(/\.enc$/);
    expect(fileOf(res, 'README.txt')).toContain('files/sales/quotes/\r\n');
  });

  it('a person’s says which invoices they created, issued and marked as paid, not what’s in them', async () => {
    const both = await issue(await draft({ text: 'Hemligt.' }, 'johan'), 'johan');
    const created = await draft({}, 'johan');
    const issued = await issue(await draft(), 'johan');
    const paid = await pay(await issue(await draft()), today);
    await issue(await draft());
    const res = await exportOf({ scope: 'member', memberId: await memberIdOf('johan') });
    expect(fileOf(res, 'sales/invoices-worked-on.csv')).toBe(
      '\uFEFFnumber,dated_on,created,issued,paid,created_at\r\n' +
        `F-2027-0001,${today},true,true,false,${both.createdAt}\r\n` +
        `,${today},true,false,false,${created.createdAt}\r\n` +
        `F-2027-0002,${today},false,true,false,${issued.createdAt}\r\n` +
        `F-2027-0003,${today},false,false,true,${paid.createdAt}\r\n`,
    );
    // The PDFs are about the customer, and stay out of it.
    expect([...unzip(res.rawPayload).keys()].filter((name) => name.endsWith('.pdf'))).toEqual([]);
    const all = everythingIn(res);
    for (const text of ['Lindholm', 'Hemligt', 'Konsulttimmar']) {
      expect(all, text).not.toContain(text);
    }
  });
});

describe('deletions (§12)', () => {
  it('a customer’s issued invoices stay as they were, for as long as the page says', async () => {
    const issued = await issue(await draft());
    const open = await draft();
    const before = await rowOf(issued.id);
    const pdf = (await get(`/invoices/${issued.id}/pdf`)).rawPayload;
    const [sent, kept] = [await sentQuote(), await sentQuote()];
    expect(
      (await post(`/quotes/${kept}/answer`, { from: 'sent', to: 'accepted' })).statusCode,
    ).toBe(200);
    const keptFile = (await quoteRow(kept))?.pdfFile;
    expect(await readdir(salesFolder())).toHaveLength(3);
    const shown = await get(`/privacy/customers/${lindholm}/erasure`);
    expect(shown.json<{ outcomes: unknown[] }>().outcomes).toEqual(
      expect.arrayContaining([
        { table: 'invoices', action: 'deleted', rows: 1 },
        {
          table: 'invoices',
          action: 'kept',
          rows: 1,
          until: '2035-12-31',
          why: 'issued-invoices',
        },
      ]),
    );
    const res = await post(`/privacy/customers/${lindholm}/erase`, { name: 'Lindholm Bygg AB' });
    expect(res.statusCode, res.body).toBe(200);
    // Not a letter of it changed: only the link is gone.
    expect(await rowOf(issued.id)).toEqual({ ...before, customerId: null });
    expect((await get(`/invoices/${issued.id}`)).json()).toEqual({ ...issued, customer: null });
    expect((await get(`/invoices/${open.id}`)).statusCode).toBe(404);
    expect(await t.db.$count(invoiceLines)).toBe(1);
    // The PDFs go with their documents, and the ones the law keeps stay (§12).
    expect((await get(`/invoices/${issued.id}/pdf`)).rawPayload.equals(pdf)).toBe(true);
    expect((await get(`/quotes/${sent}/pdf`)).statusCode).toBe(404);
    expect((await readdir(salesFolder())).sort()).toEqual([before?.pdfFile, keptFile].sort());
  });

  it('a person’s invoices stay, without their name', async () => {
    const both = await issue(await draft({}, 'johan'), 'johan');
    const open = await draft({}, 'johan');
    const other = await issue(await draft());
    const paid = await pay(await issue(await draft()), today);
    const id = await memberIdOf('johan');
    const shown = await get(`/privacy/members/${id}/erasure`);
    expect(shown.json<{ outcomes: unknown[] }>().outcomes).toContainEqual({
      table: 'invoices',
      action: 'anonymised',
      rows: 3,
    });
    const { email } = app.people.johan;
    const res = await post(`/privacy/members/${id}/erase`, { email });
    expect(res.statusCode, res.body).toBe(200);
    const gone = { createdBy: null, issuedBy: null };
    expect((await get(`/invoices/${both.id}`)).json()).toEqual({ ...both, ...gone });
    expect((await get(`/invoices/${open.id}`)).json()).toEqual({ ...open, ...gone });
    expect((await get(`/invoices/${other.id}`)).json()).toEqual(other);
    // The payment stays, as the law's records do.
    expect((await get(`/invoices/${paid.id}`)).json()).toEqual({ ...paid, paidBy: null });
    const stored = JSON.stringify(await t.db.select().from(invoices));
    expect(stored).not.toContain(app.people.johan.id);
  });
});

describe('the nightly job (§11)', () => {
  it('deletes a cancelled invoice before its cancellation, which keeps naming it (T45)', async () => {
    const original = await issue(await draft());
    await app.setClock(Date.parse('2028-02-01T09:00:00.000Z'));
    const cancellation = await cancel(original);
    const pdf = (await get(`/invoices/${cancellation.id}/pdf`)).rawPayload;
    expect(await deleteExpiredDocuments(t.db, new Date('2036-01-01T02:00:00.000Z'))).toBe(1);
    expect((await get(`/invoices/${original.id}`)).statusCode).toBe(404);
    expect((await get(`/invoices/${cancellation.id}`)).json()).toEqual({
      ...cancellation,
      cancels: { id: null, number: 'F-2027-0001', issuedOn: today },
    });
    expect((await get(`/invoices/${cancellation.id}/pdf`)).rawPayload.equals(pdf)).toBe(true);
    expect(await deleteExpiredDocuments(t.db, new Date('2037-01-01T02:00:00.000Z'))).toBe(1);
    expect(await t.db.$count(invoices)).toBe(0);
  });

  it('deletes an invoice and a quote the day after their last one, and nothing else', async () => {
    const issued = await issue(await draft());
    const open = await draft();
    const at = new Date(now);
    const quote = (id: string, keepUntil: string | null) => ({
      id,
      companyId: app.companyIds[swedish],
      status: keepUntil === null ? ('draft' as const) : ('sent' as const),
      datedOn: today,
      language: 'sv' as const,
      keepUntil,
      createdAt: at,
      updatedAt: at,
    });
    const [over, last, never] = [
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
    ] as const;
    await t.db
      .insert(quotes)
      .values([quote(over, '2035-12-30'), quote(last, '2035-12-31'), quote(never, null)]);
    await t.db.insert(quoteLines).values({
      id: over,
      companyId: app.companyIds[swedish],
      quoteId: over,
      position: 0,
      ...line(),
    });
    const left = async () => [
      (await t.db.select({ id: invoices.id }).from(invoices)).map((row) => row.id).sort(),
      (await t.db.select({ id: quotes.id }).from(quotes).orderBy(asc(quotes.id))).map((r) => r.id),
    ];
    const both = [issued.id, open.id].sort();
    expect(await deleteExpiredDocuments(t.db, new Date('2035-12-30T23:00:00.000Z'))).toBe(0);
    expect(await deleteExpiredDocuments(t.db, new Date('2035-12-31T23:00:00.000Z'))).toBe(1);
    expect(await left()).toEqual([both, [last, never]]);
    expect(await t.db.$count(quoteLines)).toBe(0);
    expect(await deleteExpiredDocuments(t.db, new Date('2036-01-01T02:00:00.000Z'))).toBe(2);
    expect(await left()).toEqual([[open.id], [never]]);
    const lines = await t.db
      .select()
      .from(invoiceLines)
      .where(inArray(invoiceLines.invoiceId, both));
    expect(lines.map((one) => one.invoiceId)).toEqual([open.id]);
  });
});

// Last: nothing of the Swedish company is left after it.
describe('deleting the company (§12)', () => {
  it('takes all of its invoices and PDFs with it, issued ones too, and no other’s', async () => {
    await issue(await draft());
    expect(await readdir(salesFolder())).toHaveLength(1);
    await draft();
    const german = {
      customerId: hansen,
      lines: [line()],
      supplyFrom: null,
      supplyTo: null,
      paymentTermsDays: 14,
      reference: null,
      text: null,
      language: 'de',
    };
    expect((await post('/invoices', german, 'katrin')).statusCode).toBe(201);
    const other = join(t.config.storageDir, 'uploads', 'sales', app.companyIds[germanCompany]);
    await mkdir(other, { recursive: true });
    const res = await post('/privacy/company/delete', { workspace: swedish, exported: true });
    expect(res.statusCode, res.body).toBe(204);
    for (const table of [invoices, invoiceLines]) {
      const left = await t.db.select({ companyId: table.companyId }).from(table);
      expect(left).toEqual([{ companyId: app.companyIds[germanCompany] }]);
    }
    expect(await t.db.$count(documentCounters)).toBe(0);
    await expect(readdir(salesFolder())).rejects.toThrow('ENOENT');
    expect(await readdir(other)).toEqual([]);
  });
});
