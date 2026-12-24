// The PDFs of quotes and invoices against the test database and a real folder (SPEC-sales §9, §17,
// §18, T44): made once, right after the document goes out or when it's first opened, encrypted on disk,
// refused when the file isn't what was made, and only for whoever may see the document. What's printed
// is read back from the file itself. The drawing's own tests are in pdf/document-pdf.test.ts, and the
// cross-company half in tests/tenancy.db.test.ts. Everyone here is made up.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eq, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { makePng } from '../../../../tests/fixtures/images.ts';
import type { IdentityApp } from '../../../../tests/setup/identity-app.ts';
import { readPdf } from '../../../../tests/setup/read-pdf.ts';
import {
  createSalesApp,
  errorOf,
  german,
  line,
  refusal,
  swedish,
  type SalesApp,
  type Who,
} from '../../../../tests/setup/sales-app.ts';
import type { Invoice, InvoiceReview } from '../../../shared/sales/invoice.ts';
import { maxLines } from '../../../shared/sales/lines.ts';
import type { Quote } from '../../../shared/sales/quote.ts';
import { companies, invoices, quotes } from '../../db/schema/index.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { forCompany, type CompanyScope } from '../identity/scope.ts';
import { createDocumentPdfs } from './pdfs.ts';

let app: SalesApp;
let t: IdentityApp;
let lindholm: string;
let hansen: string;

beforeAll(async () => {
  app = await createSalesApp();
  ({ t } = app);
});
afterAll(() => t.close());
beforeEach(async () => {
  await rm(join(t.config.storageDir, 'uploads'), { recursive: true, force: true });
  ({ lindholm, hansen } = await app.startOver());
});

const get = (path: string, who: Who = 'johan') => app.request('GET', path, who);
async function post<T>(path: string, payload: object, who: Who): Promise<T> {
  const res = await app.request('POST', path, who, payload);
  expect(res.statusCode, res.body).toBeLessThan(300);
  return res.json<T>();
}

async function sentQuote(over: object = {}, who: Who = 'johan'): Promise<Quote> {
  const quote = await post<Quote>(
    '/quotes',
    {
      customerId: lindholm,
      lines: [line()],
      validUntil: '2027-02-12',
      reference: null,
      text: null,
      language: 'sv',
      ...over,
    },
    who,
  );
  const seen = { updatedAt: quote.updatedAt, total: quote.totals?.total };
  return post(`/quotes/${quote.id}/send`, seen, who);
}

const invoiceInput = (over: object = {}) => ({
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
async function issuedInvoice(over: object = {}, who: Who = 'johan'): Promise<Invoice> {
  const invoice = await post<Invoice>('/invoices', invoiceInput(over), who);
  const review = await get(`/invoices/${invoice.id}/review`, who);
  const { printed, confirm } = review.json<InvoiceReview>();
  const seen = { updatedAt: invoice.updatedAt, printed, confirmed: confirm };
  return post(`/invoices/${invoice.id}/issue`, seen, who);
}

const folder = (workspace: typeof swedish | typeof german = swedish) =>
  join(t.config.storageDir, 'uploads', 'sales', app.companyIds[workspace]);
const filesOf = (workspace?: typeof swedish | typeof german) =>
  readdir(folder(workspace)).catch(() => []);
async function rowOf(table: typeof quotes | typeof invoices, id: string) {
  const [row] = await t.db.select().from(table).where(eq(table.id, id));
  if (row === undefined) throw new Error('no such document');
  return row;
}
/** The document's file on disk, as its row names it. */
async function fileOf(table: typeof quotes | typeof invoices, id: string): Promise<string> {
  const { pdfFile } = await rowOf(table, id);
  if (pdfFile === null) throw new Error('no PDF yet');
  return join(folder(), pdfFile);
}
const pdfOf = async (path: string, who: Who = 'johan') => {
  const res = await get(`${path}/pdf`, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.rawPayload;
};

/** Nothing can be written where a file is in the folder's place. */
async function blockTheFolder(): Promise<string> {
  const inTheWay = join(t.config.storageDir, 'uploads', 'sales');
  await mkdir(join(t.config.storageDir, 'uploads'), { recursive: true });
  await writeFile(inTheWay, '');
  return inTheWay;
}

describe('making a PDF (§9)', () => {
  it('happens right after a document goes out, once, and encrypted on disk', async () => {
    const quote = await sentQuote();
    expect(await filesOf()).toHaveLength(1);
    const invoice = await issuedInvoice();
    const files = await filesOf();
    expect(files).toHaveLength(2);

    for (const [table, document, path] of [
      [quotes, quote, `/quotes/${quote.id}`],
      [invoices, invoice, `/invoices/${invoice.id}`],
    ] as const) {
      const { pdfFile, pdfSha256 } = await rowOf(table, document.id);
      expect(files).toContain(pdfFile);
      // Its name says nothing, and what's on the disk isn't a PDF (§17).
      expect(pdfFile).toMatch(/^[0-9a-f-]{36}\.enc$/);
      expect(pdfFile).not.toContain(document.id);
      const stored = await readFile(await fileOf(table, document.id));
      expect(stored.includes('%PDF')).toBe(false);
      expect(stored.includes('Lindholm')).toBe(false);
      const opened = await pdfOf(path);
      expect(opened.subarray(0, 5).toString()).toBe('%PDF-');
      expect(createHash('sha256').update(opened).digest('hex')).toBe(pdfSha256);
    }
    expect(await filesOf()).toEqual(files);
  });

  it('has what the document kept, and stays the same when everything else changes', async () => {
    const invoice = await issuedInvoice({ reference: 'Beställning 7', text: 'Tack!' });
    const before = await pdfOf(`/invoices/${invoice.id}`);
    const { text, title, author } = readPdf(before);
    for (const printed of [
      'Nordvik & Lund AB',
      'Lindholm Bygg AB',
      'Kajgatan 4',
      '211 19 Malmö',
      'F-2027-0001',
      '13 januari 2027',
      '12 februari 2027',
      'Konsulttimmar',
      '7,5 tim',
      '850,00',
      '6 375,00',
      '25 %',
      '1 593,75',
      '7 968,75 kr',
      '991-2346',
      'Beställning 7',
      'Tack!',
      'Godkänd för F-skatt',
      'Sida 1 av 1',
    ]) {
      expect(text).toContain(printed);
    }
    expect([title, author]).toEqual(['Faktura F-2027-0001', 'Nordvik & Lund AB']);

    await app.setCustomer(lindholm, { name: 'Another name', city: 'Lund' });
    await app.setProfile(swedish, { street: 'Elsewhere 1' });
    await app.setBank(swedish, { bankgiro: '5402-9681' });
    expect((await pdfOf(`/invoices/${invoice.id}`)).equals(before)).toBe(true);
  });

  it('prints a German document by German rules, in the language it was written in', async () => {
    const invoice = await issuedInvoice(
      {
        customerId: hansen,
        language: 'de',
        lines: [line({ description: 'Heizung gewartet' })],
      },
      'katrin',
    );
    const { text } = readPdf(await pdfOf(`/invoices/${invoice.id}`, 'katrin'));
    for (const printed of [
      'Rechnung',
      'RE-2027-0001',
      '7,5 Std.',
      '19 %',
      '1.211,25',
      '7.586,25 €',
      'DE89 3704 0044 0532 0130 00',
      'Geschäftsführung: Greta Bergmann',
      'Seite 1 von 1',
    ]) {
      expect(text).toContain(printed);
    }
  });

  it('knows its own country, also once the company’s has changed since', async () => {
    const quote = await sentQuote();
    // Never through the page, which locks the country (SPEC-company §7).
    await rm(await fileOf(quotes, quote.id));
    await t.db.update(quotes).set({ pdfFile: null }).where(eq(quotes.id, quote.id));
    await t.db.update(companies).set({ country: 'DE' }).where(eq(companies.slug, swedish));
    expect(readPdf(await pdfOf(`/quotes/${quote.id}`)).text).toContain('7 968,75 kr');
  });

  it('has the company’s logo of that moment, and does without one that’s gone', async () => {
    const upload = (bytes: Buffer) =>
      t.request('PUT', `/api/c/${swedish}/company/logo`, {
        cookies: [app.session.astrid],
        body: bytes,
        contentType: 'image/png',
      });
    expect((await upload(makePng())).statusCode).toBe(200);
    const first = await sentQuote();
    expect(readPdf(await pdfOf(`/quotes/${first.id}`)).images).toBe(1);

    await rm(join(t.config.storageDir, 'uploads', 'company'), { recursive: true });
    expect((await upload(makePng({ width: 48 }))).statusCode).toBe(200);
    await rm(join(t.config.storageDir, 'uploads', 'company'), { recursive: true });
    const second = await sentQuote();
    expect(readPdf(await pdfOf(`/quotes/${second.id}`)).images).toBe(0);
    // The first one keeps the logo it went out with.
    expect(readPdf(await pdfOf(`/quotes/${first.id}`)).images).toBe(1);
  });

  it('never stops a document from going out: a PDF that failed is made when it’s opened', async () => {
    const inTheWay = await blockTheFolder();
    const invoice = await issuedInvoice();
    expect(invoice).toMatchObject({ status: 'open', number: 'F-2027-0001' });
    expect(await rowOf(invoices, invoice.id)).toMatchObject({ pdfFile: null, pdfSha256: null });
    expect(t.logText()).toContain('the PDF of this invoice wasn’t made');
    expect(t.logText()).not.toContain('Lindholm');
    // Still failing: an answer that says so, and nothing half made.
    expect((await get(`/invoices/${invoice.id}/pdf`)).statusCode).toBe(500);

    await rm(inTheWay);
    expect(readPdf(await pdfOf(`/invoices/${invoice.id}`)).text).toContain('F-2027-0001');
    expect(await filesOf()).toHaveLength(1);
  });

  it('keeps its file when the connection drops before the database’s answer', async () => {
    const quote = await sentQuote();
    const none = { pdfFile: null, pdfSha256: null };
    await t.db.update(quotes).set(none).where(eq(quotes.id, quote.id));
    // The row is written, and then nobody hears about it.
    const scope = forCompany(t.db, app.companyIds[swedish]);
    const dropped = {
      ...scope,
      update: (table: typeof quotes) => ({
        set: (file: object) => ({
          where: async (condition: SQL) => {
            await scope.update(table).set(file).where(condition);
            throw new Error('the connection was lost');
          },
        }),
      }),
    } as unknown as CompanyScope;
    const { dataKey, storageDir } = t.config;
    const pdfs = createDocumentPdfs({ cipher: createFieldCipher(dataKey), storageDir });
    await expect(pdfs.open(dropped, 'quote', quote.id, new Date())).rejects.toThrow('was lost');
    expect((await rowOf(quotes, quote.id)).pdfFile).not.toBeNull();
    expect(readPdf(await pdfOf(`/quotes/${quote.id}`)).text).toContain('O-2027-0001');
  });

  it('is done, with the issuing and the logo, within 3 seconds for 100 lines (§9)', async () => {
    const logo = await t.request('PUT', `/api/c/${swedish}/company/logo`, {
      cookies: [app.session.astrid],
      body: makePng({ width: 1000, height: 250 }),
      contentType: 'image/png',
    });
    expect(logo.statusCode).toBe(200);
    const lines = Array.from({ length: maxLines }, (_, i) =>
      line({ description: `Rad ${String(i + 1)}: ${'Målning av väggar och tak. '.repeat(18)}` }),
    );
    const invoice = await post<Invoice>('/invoices', invoiceInput({ lines }), 'johan');
    const { printed, confirm } = (
      await get(`/invoices/${invoice.id}/review`)
    ).json<InvoiceReview>();
    const seen = { updatedAt: invoice.updatedAt, printed, confirmed: confirm };
    const start = performance.now();
    await post(`/invoices/${invoice.id}/issue`, seen, 'johan');
    expect(performance.now() - start).toBeLessThan(3000);
    const { pages, text } = readPdf(await pdfOf(`/invoices/${invoice.id}`));
    expect(pages.length).toBeGreaterThan(5);
    expect(text).toContain('Rad 100:');
  });

  it.each(['quotes', 'invoices'] as const)(
    'happens once when several people open one of the %s first at the same moment',
    async (kind) => {
      const inTheWay = await blockTheFolder();
      const { id } = kind === 'quotes' ? await sentQuote() : await issuedInvoice();
      await rm(inTheWay);
      // Each a second apart by the clock, so two PDFs made here would differ.
      const all = await Promise.all(
        [1, 2, 3, 4, 5].map((n) => {
          t.clock.now += n * 1000;
          return pdfOf(`/${kind}/${id}`, n % 2 === 0 ? 'johan' : 'astrid');
        }),
      );
      expect(new Set(all.map((bytes) => bytes.toString('base64'))).size).toBe(1);
      expect(await filesOf()).toHaveLength(1);
    },
  );
});

describe('opening a PDF (§14, §17)', () => {
  it('downloads it, named after its number, and keeps it out of every cache', async () => {
    const { id } = await issuedInvoice();
    const res = await get(`/invoices/${id}/pdf`);
    expect(res.headers).toMatchObject({
      'content-type': 'application/pdf',
      'content-disposition': 'attachment; filename="Faktura-F-2027-0001.pdf"',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-length': String(res.rawPayload.length),
    });
  });

  it('gives a number with a slash a name every system takes', async () => {
    await app.setProfile(swedish, { quoteNumbering: 'O/{YYYY}/{0001}' });
    const { id, number } = await sentQuote({ language: 'en' });
    expect(number).toBe('O/2027/0001');
    const res = await get(`/quotes/${id}/pdf`);
    expect(res.headers['content-disposition']).toBe('attachment; filename="Quote-O-2027-0001.pdf"');
  });

  it('answers 404 for a draft, one that doesn’t exist and another company’s, and 403 to staff', async () => {
    const draft = await post<Invoice>('/invoices', invoiceInput(), 'johan');
    const { id } = await issuedInvoice();
    const quote = await sentQuote();
    expect(refusal(await get(`/invoices/${draft.id}/pdf`))[0]).toBe(404);
    expect(refusal(await get(`/invoices/${quote.id}/pdf`))[0]).toBe(404);
    for (const path of [`/invoices/${id}/pdf`, `/quotes/${quote.id}/pdf`]) {
      expect(refusal(await get(path, 'katrin'))[0]).toBe(404);
      expect(refusal(await get(path, 'layla'))[0]).toBe(403);
    }
    expect((await get('/invoices/not-an-id/pdf')).statusCode).toBeGreaterThanOrEqual(400);
  });

  it('refuses a file that was changed, swapped or lost, says so in the log, and makes no new one', async () => {
    const invoice = await issuedInvoice();
    const other = await issuedInvoice({ lines: [line({ unitPrice: 100 })] });
    const file = await fileOf(invoices, invoice.id);
    const sealed = await readFile(file);
    const row = await rowOf(invoices, invoice.id);

    const changed = Buffer.from(sealed);
    changed[200] = (changed[200] ?? 0) ^ 1;
    const tampering = [
      () => writeFile(file, changed),
      // Another invoice's real file, in this one's place.
      async () => copyFile(await fileOf(invoices, other.id), file),
      () => writeFile(file, ''),
      () => rm(file),
    ];
    const logged = await t.storedDuring('document_file_refused', async () => {
      for (const tamper of tampering) {
        await tamper();
        const res = await get(`/invoices/${invoice.id}/pdf`);
        expect(refusal(res)).toEqual([500, 'PDF_DAMAGED']);
        expect(await rowOf(invoices, invoice.id)).toEqual(row);
      }
    });
    expect(logged).toHaveLength(4);
    expect(logged[0]).toMatchObject({
      companyId: app.companyIds[swedish],
      outcome: 'blocked',
      details: { documentId: invoice.id },
    });

    // The real one back in its place opens again.
    await writeFile(file, sealed);
    expect(readPdf(await pdfOf(`/invoices/${invoice.id}`)).text).toContain('F-2027-0001');
  });

  it('refuses a real file of the document that isn’t the one its row names by checksum', async () => {
    const quote = await sentQuote();
    await t.db
      .update(quotes)
      .set({ pdfSha256: 'ab'.repeat(32) })
      .where(eq(quotes.id, quote.id));
    expect(refusal(await get(`/quotes/${quote.id}/pdf`))).toEqual([500, 'PDF_DAMAGED']);
  });

  it('has no names of staff, IDs or paths, in its text or its properties', async () => {
    const quote = await sentQuote();
    const invoice = await issuedInvoice();
    for (const [table, id, path] of [
      [quotes, quote.id, `/quotes/${quote.id}`],
      [invoices, invoice.id, `/invoices/${invoice.id}`],
    ] as const) {
      const { pdfFile } = await rowOf(table, id);
      const bytes = await pdfOf(path);
      const { text, everything } = readPdf(bytes);
      const secrets = [
        'Johan Ek',
        'Astrid',
        'Eva Berg',
        id,
        lindholm,
        app.companyIds[swedish],
        app.people.johan.id,
        pdfFile ?? '',
        'uploads',
        t.config.storageDir,
      ];
      for (const secret of secrets) {
        expect(text).not.toContain(secret);
        expect(everything).not.toContain(secret);
      }
    }
  });
});

describe('a character the PDF’s fonts can’t show (§9)', () => {
  const lines = [
    line(),
    line({ description: 'Målning 🎨', vatRate: 'exempt', exemptReason: '免税' }),
  ];

  it('stops a quote and an invoice, and names each field without what’s in it', async () => {
    await app.setCustomer(lindholm, { name: '山田 AB', city: 'Malmö 🌊' });
    await app.setProfile(swedish, { street: 'Hamngatan ➊' });
    const more = { lines, reference: 'Ref ✂', text: 'Tack 😀' };
    const fields = {
      'document.lines.2.description': 'unprintable',
      'document.lines.2.exemptReason': 'unprintable',
      'document.reference': 'unprintable',
      'document.text': 'unprintable',
      'customer.name': 'unprintable',
      'customer.city': 'unprintable',
      'company.street': 'unprintable',
    };

    const quote = await post<Quote>(
      '/quotes',
      { customerId: lindholm, validUntil: '2027-02-12', language: 'sv', ...more },
      'johan',
    );
    expect(quote.missing).toEqual({ quote: [], company: [] });
    expect(quote.unprintable).toContainEqual({
      on: 'customer',
      field: 'name',
      characters: '山 田',
    });
    const sending = await app.request('POST', `/quotes/${quote.id}/send`, 'johan', {
      updatedAt: quote.updatedAt,
      total: quote.totals?.total,
    });
    expect(errorOf(sending)).toMatchObject({ code: 'NOT_READY', fields });
    expect(Object.keys(errorOf(sending).fields ?? {}).sort()).toEqual(Object.keys(fields).sort());
    expect(sending.body).not.toMatch(/山|🎨|免/u);

    const invoice = await post<Invoice>('/invoices', invoiceInput(more), 'johan');
    const issuing = await app.request('POST', `/invoices/${invoice.id}/issue`, 'johan', {
      updatedAt: invoice.updatedAt,
      printed: '0'.repeat(64),
      confirmed: null,
    });
    expect(errorOf(issuing)).toMatchObject({ code: 'NOT_READY', fields });
    expect(await rowOf(invoices, invoice.id)).toMatchObject({ number: null });
    expect(await filesOf()).toEqual([]);
  });

  it('stops nothing once it’s gone, and a document that’s out has none', async () => {
    const invoice = await issuedInvoice({ text: 'Tack så mycket, Müller & Søn' });
    expect(invoice.unprintable).toEqual([]);
    const { unprintable } = await sentQuote();
    expect(unprintable).toEqual([]);
  });
});
