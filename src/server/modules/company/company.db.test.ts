// The company profile against the test database (SPEC-company §12, T27): who may see and change
// it (ADM-1, TEN-1); per-country checks with 422s (INP-1); ID numbers and bank accounts encrypted
// and bound to their company (DB-3); bank details and the country only with a fresh code (ADM-2),
// and every Owner told of new bank details; the country locked by any quote or invoice and the
// number patterns by the first issued document; the logo's whole path (INP-5, RATE-1); and the
// events, with field names and never values (LOG-1, LOG-2).
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cmykJpeg,
  exifWithGps,
  gpsMarker,
  jpegWith,
  makePng,
  pngText,
} from '../../../../tests/fixtures/images.ts';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import type { CompanyView } from '../../../shared/company/view.ts';
import {
  companies,
  companyProfiles,
  documentCounters,
  quotes,
  users,
} from '../../db/schema/index.ts';
import { maxLogoBytes } from './logo-image.ts';

const workspace = 'nordvik-lund';
const german = 'bergmann-haustechnik';
const base = `/api/c/${workspace}/company`;
const minute = 60_000;

// Made-up numbers that pass their checks. The IBANs are SWIFT's published samples.
const orgNumber = '559123-4561';
const swedishIban = 'SE4550000000058398257466';
const germanIban = 'DE89370400440532013000';

const swedish = {
  name: 'Nordvik & Lund AB',
  street: 'Hamngatan 12',
  street2: '',
  postalCode: '11147',
  city: 'Stockholm',
  paymentTermsDays: 30,
  privacyContact: 'Integritet@Nordvik-Lund.example',
  quoteNumbering: 'O-{YYYY}-{0001}',
  invoiceNumbering: 'F-{YYYY}-{0001}',
  taxNumber: '5591234561',
  vatNumber: 'SE559123456101',
  smallBusinessExempt: false,
  fSkatt: true,
  aktiebolag: true,
  seat: 'Stockholm',
};

const germanDetails = {
  name: 'Bergmann Haustechnik GmbH',
  street: 'Lindenstraße 4',
  street2: null,
  postalCode: '50667',
  city: 'Köln',
  paymentTermsDays: 14,
  privacyContact: null,
  quoteNumbering: 'AN-{YYYY}-{0001}',
  invoiceNumbering: 'RE-{YYYY}-{0001}',
  taxNumber: '21/815/08150',
  vatNumber: 'DE123456789',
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
let storageDir: string;
let companyA: string;
let companyB: string;
const people = {} as Record<'astrid' | 'bo' | 'johan' | 'layla' | 'greta', Person>;

beforeAll(async () => {
  storageDir = mkdtempSync(join(tmpdir(), 'erp-company-'));
  t = await createIdentityApp({ storageDir });
});

afterAll(async () => {
  await t.close();
  rmSync(storageDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await t.reset();
  companyA = await t.addCompany(workspace, 'Nordvik & Lund AB');
  companyB = await t.addCompany(german, 'Bergmann Haustechnik GmbH', 'DE');
  const add = async (
    key: keyof typeof people,
    name: string,
    email: string,
    company: string,
    role: 'owner' | 'manager' | 'employee',
  ) => {
    people[key] = await t.addPerson(name, email);
    await t.addMember(company, people[key].id, role);
  };
  await add('astrid', 'Astrid Lindqvist', 'astrid@nordvik-lund.example', companyA, 'owner');
  await add('bo', 'Bo Sjöberg', 'bo@nordvik-lund.example', companyA, 'owner');
  await add('johan', 'Johan Ek', 'johan@nordvik-lund.example', companyA, 'manager');
  await add('layla', 'Layla Haddad', 'layla@nordvik-lund.example', companyA, 'employee');
  await add('greta', 'Greta Bergmann', 'greta@bergmann-haustechnik.example', companyB, 'owner');
  await t.db.update(users).set({ emailLanguage: 'sv' }).where(eq(users.id, people.bo.id));
});

const yearIn = (timeZone: string) =>
  new Intl.DateTimeFormat('en', { timeZone, year: 'numeric' }).format(new Date(t.clock.now));

async function signedIn(key: keyof typeof people, reauth = false): Promise<string> {
  const ws = key === 'greta' ? german : workspace;
  const session = await t.signIn(ws, people[key]);
  if (reauth) await t.reauthenticate(ws, session, people[key]);
  return session;
}

const put = (session: string, path: string, payload: object) =>
  t.request('PUT', `${base}${path}`, { cookies: [session], payload });

const view = (res: LightMyRequestResponse) => res.json<CompanyView>();

async function rawProfile(companyId = companyA) {
  const [row] = await t.db
    .select()
    .from(companyProfiles)
    .where(eq(companyProfiles.companyId, companyId));
  return row;
}

const logoDir = (companyId = companyA) => join(storageDir, 'uploads', 'company', companyId);

function uploadLogo(session: string, body: Buffer, contentType = 'image/png') {
  return t.request('PUT', `${base}/logo`, { cookies: [session], body, contentType });
}

describe('who may see and change the profile (ADM-1, TEN-1)', () => {
  it('refuses a Manager and an Employee with 403 everywhere but the logo, and changes nothing', async () => {
    for (const key of ['johan', 'layla'] as const) {
      const session = await signedIn(key);
      const answers = [
        await t.request('GET', base, { cookies: [session] }),
        await put(session, '', swedish),
        await put(session, '/bank', { bankgiro: '991-2346' }),
        await put(session, '/country', { country: 'DE' }),
        await uploadLogo(session, makePng()),
        await t.request('DELETE', `${base}/logo`, { cookies: [session] }),
      ];
      expect(answers.map((res) => res.statusCode)).toEqual([403, 403, 403, 403, 403, 403]);
    }
    expect(await rawProfile()).toBeUndefined();
    expect(t.events('company_updated')).toEqual([]);
  });

  it('answers 401 with no session', async () => {
    expect((await t.request('GET', base)).statusCode).toBe(401);
    expect((await t.request('GET', `${base}/logo`)).statusCode).toBe(401);
  });

  it('shows another company’s Owner nothing of this one', async () => {
    const greta = await signedIn('greta');
    const res = await t.request('GET', base, { cookies: [greta] });
    expect(res.statusCode).not.toBe(200);
    expect(res.body).not.toContain('Nordvik');
  });
});

describe('a company that hasn’t saved its page yet', () => {
  it('gets its country’s defaults and everything it still needs to invoice', async () => {
    const res = await t.request('GET', base, { cookies: [await signedIn('astrid')] });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const year = yearIn('Europe/Stockholm');
    expect(view(res)).toMatchObject({
      country: 'SE',
      profile: {
        name: 'Nordvik & Lund AB',
        paymentTermsDays: 14,
        quoteNumbering: 'O-{YYYY}-{0001}',
        invoiceNumbering: 'F-{YYYY}-{0001}',
        taxNumber: null,
      },
      countryLocked: false,
      numberingLocked: { quote: false, invoice: false },
      nextNumbers: { quote: `O-${year}-0001`, invoice: `F-${year}-0001` },
      logo: null,
      logoPrints: false,
    });
    expect(view(res).missing).toEqual(
      expect.arrayContaining(['street', 'postalCode', 'city', 'taxNumber', 'bankAccount']),
    );
  });

  it('a German company gets Germany’s patterns', async () => {
    const res = await t.request('GET', `/api/c/${german}/company`, {
      cookies: [await signedIn('greta')],
    });
    const year = yearIn('Europe/Berlin');
    expect(view(res).nextNumbers).toEqual({ quote: `AN-${year}-0001`, invoice: `RE-${year}-0001` });
    expect(view(res).missing).toEqual(expect.arrayContaining(['state', 'legalForm', 'iban']));
  });
});

describe('saving the details (§3, §4)', () => {
  it('saves a Swedish company’s details in their standard form', async () => {
    const res = await put(await signedIn('astrid'), '', { ...swedish, name: 'Nordvik & Lund' });
    expect(res.statusCode).toBe(200);
    expect(view(res).profile).toMatchObject({
      name: 'Nordvik & Lund',
      street2: null,
      postalCode: '111 47',
      privacyContact: 'integritet@nordvik-lund.example',
      taxNumber: orgNumber,
      vatNumber: 'SE559123456101',
      fSkatt: true,
    });
    expect(view(res).missing).toEqual(['bankAccount']);
    const [company] = await t.db.select().from(companies).where(eq(companies.id, companyA));
    expect(company?.name).toBe('Nordvik & Lund');
  });

  it('keeps the org. and VAT numbers encrypted, bound to their company (DB-3)', async () => {
    await put(await signedIn('astrid'), '', swedish);
    const row = await rawProfile();
    expect(row?.taxNumber).toMatch(/^v1:/);
    expect(row?.vatNumber).toMatch(/^v1:/);
    expect(JSON.stringify(row)).not.toContain('5591234561');
    expect(JSON.stringify(row)).not.toContain(orgNumber);
    expect(row?.street).toBe('Hamngatan 12'); // the address isn't secret: it prints on invoices

    // Copied into another company's row, the ciphertext doesn't open.
    const greta = await signedIn('greta');
    await t.request('PUT', `/api/c/${german}/company`, {
      cookies: [greta],
      payload: germanDetails,
    });
    await t.db
      .update(companyProfiles)
      .set({ taxNumber: row?.taxNumber ?? null })
      .where(eq(companyProfiles.companyId, companyB));
    const res = await t.request('GET', `/api/c/${german}/company`, { cookies: [greta] });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain(orgNumber);
  });

  it('logs the names of the fields that changed, never their values (LOG-2)', async () => {
    const session = await signedIn('astrid');
    await put(session, '', swedish);
    t.clock.now += 1000;
    await put(session, '', { ...swedish, city: 'Göteborg', paymentTermsDays: 20 });
    const stored = await t.stored('company_updated');
    expect(stored).toHaveLength(2);
    expect(stored[1]?.details).toEqual({ fields: 'city,paymentTermsDays' });
    expect(stored[1]?.companyId).toBe(companyA);
    for (const secret of [orgNumber, '5591234561', 'SE559123456101', 'Hamngatan', 'Göteborg']) {
      expect(t.logText()).not.toContain(secret);
    }
    // Saving the same again changes nothing and logs nothing.
    await put(session, '', { ...swedish, city: 'Göteborg', paymentTermsDays: 20 });
    expect(await t.stored('company_updated')).toHaveLength(2);
  });

  it('answers 422 with what’s wrong in each field, and saves nothing', async () => {
    const session = await signedIn('astrid');
    const cases: [object, Record<string, string>][] = [
      [{ ...swedish, taxNumber: '559123-4562' }, { 'body.taxNumber': 'check-digit' }],
      [{ ...swedish, vatNumber: 'SE202100544801' }, { 'body.vatNumber': 'mismatch' }],
      [{ ...swedish, postalCode: '1114' }, { 'body.postalCode': 'format' }],
      [{ ...swedish, invoiceNumbering: 'F-{YYYY}' }, { 'body.invoiceNumbering': 'counter' }],
      [{ ...swedish, paymentTermsDays: 121 }, { 'body.paymentTermsDays': 'too_big' }],
      [{ ...swedish, city: 'Stock\u0000holm' }, { 'body.city': 'custom' }],
      [{ ...swedish, name: '' }, { 'body.name': 'too_small' }],
      [{ ...swedish, state: 'NW' }, { body: 'unrecognized_keys' }], // Germany's field
    ];
    for (const [payload, fields] of cases) {
      const res = await put(session, '', payload);
      expect(res.statusCode, JSON.stringify(fields)).toBe(422);
      expect(res.json<{ error: { fields: object } }>().error.fields).toEqual(fields);
      expect(res.body).not.toContain('559123');
    }
    expect(await rawProfile()).toBeUndefined();
  });

  it('keeps no VAT number for a company exempt from VAT', async () => {
    const res = await put(await signedIn('astrid'), '', { ...swedish, smallBusinessExempt: true });
    expect(view(res).profile.vatNumber).toBeNull();
    expect(view(res).missing).not.toContain('vatNumber');
  });

  it('keeps a German company’s register details only while it’s a GmbH or UG', async () => {
    const greta = await signedIn('greta');
    const url = `/api/c/${german}/company`;
    let res = await t.request('PUT', url, { cookies: [greta], payload: germanDetails });
    expect(res.statusCode).toBe(200);
    expect(view(res).profile).toMatchObject({
      registerNumber: 'HRB 12345',
      directors: ['Greta Bergmann'],
    });
    expect(view(res).missing).toEqual(['iban']);

    res = await t.request('PUT', url, {
      cookies: [greta],
      payload: { ...germanDetails, legalForm: 'sole-trader' },
    });
    expect(view(res).profile).toMatchObject({ registerNumber: null, directors: [], seat: null });

    res = await t.request('PUT', url, {
      cookies: [greta],
      payload: { ...germanDetails, registerCourt: null, directors: [] },
    });
    expect(view(res).missing).toEqual(expect.arrayContaining(['registerCourt', 'directors']));
  });

  it('keeps the town-only holidays of the company’s own state (SPEC-staff §7, §14)', async () => {
    const greta = await signedIn('greta');
    const url = `/api/c/${german}/company`;
    const save = (details: object) =>
      t.request('PUT', url, { cookies: [greta], payload: { ...germanDetails, ...details } });
    expect(view(await t.request('GET', url, { cookies: [greta] })).profile.municipalDays).toEqual(
      [],
    );

    const days = ['assumption-day', 'corpus-christi'];
    const saved = await save({ state: 'BY', municipalDays: days });
    // Fronleichnam is off everywhere in Bayern, so it isn't one to switch on there.
    expect(view(saved).profile.municipalDays).toEqual(['assumption-day']);
    const [event] = (await t.stored('company_updated')).slice(-1);
    expect(JSON.stringify(event)).toContain('municipalDays');

    // Moving to a state without them leaves none behind.
    const moved = await save({ state: 'NW', municipalDays: ['assumption-day'] });
    expect(view(moved).profile.municipalDays).toEqual([]);
    const refused = await save({ state: 'BY', municipalDays: ['christmas-day'] });
    expect([refused.statusCode, refused.body.includes('christmas-day')]).toEqual([422, false]);
  });

  it('refuses a new number pattern once a document of its kind is issued (§5)', async () => {
    const session = await signedIn('astrid');
    await put(session, '', swedish);
    // Seven invoices this year (T43): the next one is the eighth.
    const year = new Date(t.clock.now).getFullYear();
    await t.db
      .insert(documentCounters)
      .values({ id: randomUUID(), companyId: companyA, kind: 'invoice', year, last: 7 });
    const res = await put(session, '', { ...swedish, invoiceNumbering: 'INV-{YYYY}-{00001}' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: 'NUMBERING_LOCKED' } });
    // Other changes, and the quote pattern, still save.
    const ok = await put(session, '', { ...swedish, quoteNumbering: 'OFF-{0001}', city: 'Malmö' });
    expect(ok.statusCode).toBe(200);
    expect(view(ok).numberingLocked).toEqual({ quote: false, invoice: true });
    expect(view(ok).nextNumbers).toEqual({ quote: 'OFF-0001', invoice: `F-${year}-0008` });
  });
});

describe('bank details (§8)', () => {
  it('need a code confirmed in the last 5 minutes', async () => {
    const res = await put(await signedIn('astrid'), '/bank', { bankgiro: '991-2346' });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: { code: 'REAUTH_REQUIRED' } });
    expect(await rawProfile()).toBeUndefined();
    expect(t.mailer.sent.filter((m) => m.subject.includes('bank'))).toEqual([]);
  });

  it('are saved encrypted, and every active Owner is told which changed and by whom', async () => {
    const session = await signedIn('astrid', true);
    t.mailer.sent.length = 0;
    const res = await put(session, '/bank', {
      bankgiro: '9912346',
      plusgiro: null,
      iban: 'se45 5000 0000 0583 9825 7466',
      bic: 'ndeasess',
    });
    expect(res.statusCode).toBe(200);
    expect(view(res).profile).toMatchObject({
      bankgiro: '991-2346',
      iban: swedishIban,
      bic: 'NDEASESS',
    });
    const row = await rawProfile();
    expect(row?.bankgiro).toMatch(/^v1:/);
    expect(row?.iban).toMatch(/^v1:/);
    expect(JSON.stringify(row)).not.toContain('58398257466');

    const mails = t.mailer.sent;
    expect(mails.map((m) => m.to).sort()).toEqual([
      'astrid@nordvik-lund.example',
      'bo@nordvik-lund.example',
    ]);
    const toBo = mails.find((m) => m.to === 'bo@nordvik-lund.example');
    expect(toBo?.subject).toBe(
      'Säkerhetsvarning: bankuppgifterna för Nordvik & Lund AB har ändrats',
    );
    expect(toBo?.text).toContain('Astrid Lindqvist har ändrat bankuppgifterna');
    expect(toBo?.text).toContain('Bankgiro, IBAN och BIC');
    for (const mail of mails) {
      expect(mail.text).not.toContain('991-2346');
      expect(mail.text).not.toContain('58398257466');
      expect(mail.text).toContain('https://erp.example.com/c/nordvik-lund/settings/company');
    }

    const [event] = await t.stored('company_bank_details_changed');
    expect(event?.details).toEqual({ fields: 'bankgiro,iban,bic' });
    const alerts = await t.stored('alert_sent');
    expect(alerts.map((a) => a.details.alert)).toEqual(['bank-details', 'bank-details']);
    expect(t.logText()).not.toContain('58398257466');
  });

  it('sends nothing when nothing changed, and keeps no BIC without an IBAN', async () => {
    const session = await signedIn('astrid', true);
    await put(session, '/bank', { bankgiro: '991-2346', plusgiro: null, iban: null, bic: null });
    t.mailer.sent.length = 0;
    const res = await put(session, '/bank', {
      bankgiro: '991-2346',
      plusgiro: null,
      iban: null,
      bic: 'NDEASESS',
    });
    expect(view(res).profile.bic).toBeNull();
    expect(t.mailer.sent).toEqual([]);
    expect(await t.stored('company_bank_details_changed')).toHaveLength(1);
  });

  it('answers 422 for a wrong number, and for a field the country doesn’t have', async () => {
    const session = await signedIn('astrid', true);
    let res = await put(session, '/bank', {
      bankgiro: '991-2345',
      plusgiro: null,
      iban: null,
      bic: null,
    });
    expect(res.json()).toMatchObject({ error: { fields: { 'body.bankgiro': 'check-digit' } } });
    const greta = await signedIn('greta', true);
    res = await t.request('PUT', `/api/c/${german}/company/bank`, {
      cookies: [greta],
      payload: { iban: germanIban, bic: null, bankgiro: '991-2346' },
    });
    expect(res.statusCode).toBe(422);
    expect(await rawProfile(companyB)).toBeUndefined();
  });
});

describe('the country (§7)', () => {
  it('needs a fresh code', async () => {
    const res = await put(await signedIn('astrid'), '/country', { country: 'DE' });
    expect(res.json()).toMatchObject({ error: { code: 'REAUTH_REQUIRED' } });
  });

  it('moves the company, clearing its tax and bank details and resetting its patterns', async () => {
    const session = await signedIn('astrid', true);
    await put(session, '', { ...swedish, quoteNumbering: 'OFF-{0001}' });
    await put(session, '/bank', { bankgiro: '991-2346', plusgiro: null, iban: null, bic: null });
    const res = await put(session, '/country', { country: 'DE' });
    expect(res.statusCode).toBe(200);
    expect(view(res)).toMatchObject({
      country: 'DE',
      profile: {
        street: 'Hamngatan 12',
        city: 'Stockholm',
        paymentTermsDays: 30,
        taxNumber: null,
        vatNumber: null,
        fSkatt: false,
        aktiebolag: null,
        seat: null,
        bankgiro: null,
        quoteNumbering: 'AN-{YYYY}-{0001}',
        invoiceNumbering: 'RE-{YYYY}-{0001}',
      },
    });
    const [company] = await t.db.select().from(companies).where(eq(companies.id, companyA));
    expect(company?.country).toBe('DE');
    const [event] = await t.stored('company_country_changed');
    expect(event?.details).toEqual({ from: 'SE', to: 'DE' });
  });

  it('leaves no federal state or town-only holidays behind when it leaves Germany', async () => {
    const greta = await signedIn('greta', true);
    const url = `/api/c/${german}/company`;
    const send = (path: string, payload: object) =>
      t.request('PUT', `${url}${path}`, { cookies: [greta], payload });
    const details = { ...germanDetails, state: 'BY', municipalDays: ['assumption-day'] };
    expect(view(await send('', details)).profile.municipalDays).toEqual(['assumption-day']);
    expect((await send('/country', { country: 'SE' })).statusCode).toBe(200);
    const back = await send('/country', { country: 'DE' });
    expect(view(back).profile).toMatchObject({ state: null, municipalDays: [] });
  });

  it('is locked once the company has any quote or invoice, drafts included', async () => {
    const at = new Date(t.clock.now);
    await t.db.insert(quotes).values({
      id: randomUUID(),
      companyId: companyA,
      status: 'draft',
      datedOn: '2027-01-13',
      language: 'sv',
      createdAt: at,
      updatedAt: at,
    });
    const session = await signedIn('astrid', true);
    expect(view(await t.request('GET', base, { cookies: [session] })).countryLocked).toBe(true);
    const res = await put(session, '/country', { country: 'DE' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: 'COUNTRY_LOCKED' } });
    const [company] = await t.db.select().from(companies).where(eq(companies.id, companyA));
    expect(company?.country).toBe('SE');
    expect(await t.stored('company_country_changed')).toEqual([]);
  });

  it('changes nothing when it’s the same country', async () => {
    const res = await put(await signedIn('astrid', true), '/country', { country: 'SE' });
    expect(res.statusCode).toBe(200);
    expect(await t.stored('company_country_changed')).toEqual([]);
  });
});

describe('the logo (§6, INP-5)', () => {
  it('is stored without its metadata, under a random name, and any member can see it', async () => {
    const session = await signedIn('astrid');
    const png = makePng({ before: [pngText('Author', 'Astrid Lindqvist')] });
    const res = await uploadLogo(session, png);
    expect(res.statusCode).toBe(200);
    const { logo } = res.json<{ logo: string }>();
    const files = readdirSync(logoDir());
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(readFileSync(join(logoDir(), files[0] ?? '')).toString('latin1')).not.toContain(
      'Astrid',
    );

    const layla = await signedIn('layla');
    const image = await t.request('GET', `${base}/logo`, { cookies: [layla] });
    expect(image.statusCode).toBe(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.headers['x-content-type-options']).toBe('nosniff');
    expect(image.headers['content-disposition']).toBe('inline');
    expect(image.headers['cache-control']).toBe('private, no-cache');
    expect(image.rawPayload.toString('latin1')).not.toContain('Astrid');
    const etag = String(image.headers.etag);
    expect(etag).toContain(logo);
    const again = await t.request('GET', `${base}/logo`, {
      cookies: [layla],
      headers: { 'if-none-match': etag },
    });
    expect(again.statusCode).toBe(304);
    expect(view(await t.request('GET', base, { cookies: [session] })).logo).toBe(logo);
    const [event] = await t.stored('company_logo_changed');
    expect(event?.details).toEqual({ result: 'replaced' });
  });

  it('a JPEG loses its EXIF and the GPS position in it', async () => {
    const session = await signedIn('astrid');
    expect((await uploadLogo(session, jpegWith(exifWithGps), 'image/jpeg')).statusCode).toBe(200);
    const image = await t.request('GET', `${base}/logo`, { cookies: [session] });
    expect(image.headers['content-type']).toBe('image/jpeg');
    expect(image.rawPayload.toString('latin1')).not.toContain(gpsMarker.slice(0, 11));
    expect(readdirSync(logoDir())[0]).toMatch(/\.jpg$/);
  });

  it('says whether quotes and invoices can show it (SPEC-sales §9)', async () => {
    const session = await signedIn('astrid');
    const seen = async () => view(await t.request('GET', base, { cookies: [session] })).logoPrints;
    expect((await uploadLogo(session, makePng())).json()).toMatchObject({ logoPrints: true });
    expect(await seen()).toBe(true);
    // The page shows it, but this kind of PDF can't hold print colours.
    const inPrintColours = await uploadLogo(session, cmykJpeg(), 'image/jpeg');
    expect(inPrintColours.statusCode).toBe(200);
    expect(inPrintColours.json()).toMatchObject({ logoPrints: false });
    expect(await seen()).toBe(false);
  });

  it('replacing it deletes the old file, and removing it deletes the file too', async () => {
    const session = await signedIn('astrid');
    await uploadLogo(session, makePng());
    const [first] = readdirSync(logoDir());
    await uploadLogo(session, makePng({ width: 48 }));
    expect(readdirSync(logoDir())).toHaveLength(1);
    expect(readdirSync(logoDir())[0]).not.toBe(first);

    const res = await t.request('DELETE', `${base}/logo`, { cookies: [session] });
    expect(res.statusCode).toBe(204);
    expect(readdirSync(logoDir())).toEqual([]);
    expect((await t.request('GET', `${base}/logo`, { cookies: [session] })).statusCode).toBe(404);
    const events = await t.stored('company_logo_changed');
    expect(events.map((e) => e.details)).toContainEqual({ result: 'removed' });
  });

  it('refuses anything that isn’t a real PNG or JPEG, says why, and keeps nothing', async () => {
    const session = await signedIn('astrid');
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
    // Each is sent as image/png, as a renamed file would be (INP-5's Done when).
    const cases: [Buffer, string][] = [
      [svg, 'type'],
      [Buffer.from('<!doctype html><script>alert(1)</script>'), 'type'],
      [Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00', 'latin1'), 'type'],
      [Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj\n', 'latin1'), 'type'],
      [makePng({ width: 10_000 }), 'dimensions'],
      [makePng({ trailing: Buffer.from('<script>alert(1)</script>') }), 'structure'],
    ];
    for (const [body, reason] of cases) {
      const res = await uploadLogo(session, body);
      expect(res.statusCode, reason).toBe(422);
      expect(res.json()).toMatchObject({ error: { fields: { body: reason } } });
    }
    const rejected = await t.stored('company_logo_rejected');
    expect(rejected.map((e) => e.details.reason).sort()).toEqual([
      'dimensions',
      'structure',
      'type',
      'type',
      'type',
      'type',
    ]);
    expect(existsSync(logoDir()) ? readdirSync(logoDir()) : []).toEqual([]);
    expect(await rawProfile()).toBeUndefined();
  });

  it('refuses any other content type, and images on every other route', async () => {
    const session = await signedIn('astrid');
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
    expect((await uploadLogo(session, svg, 'image/svg+xml')).statusCode).toBe(415);
    const res = await t.request('PUT', base, {
      cookies: [session],
      body: makePng(),
      contentType: 'image/png',
    });
    expect(res.statusCode).toBe(415);
  });

  it('refuses a file over 1 MB with 413, and logs it', async () => {
    const session = await signedIn('astrid');
    for (const size of [maxLogoBytes + 1, 6 * 1024 * 1024]) {
      const res = await uploadLogo(session, Buffer.alloc(size));
      expect(res.statusCode, `${size} bytes`).toBe(413);
    }
    const events = await t.stored('company_logo_rejected');
    expect(events.map((event) => event.details)).toEqual([{ reason: 'size' }, { reason: 'size' }]);
  });

  it('takes at most 20 uploads an hour per company (RATE-1)', async () => {
    const session = await signedIn('astrid');
    for (let upload = 0; upload < 20; upload += 1) {
      expect((await uploadLogo(session, makePng())).statusCode).toBe(200);
    }
    const res = await uploadLogo(session, makePng());
    expect(res.statusCode).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    const [event] = await t.stored('rate_limit_exceeded');
    expect(event?.details).toEqual({ limit: 'logo-uploads' });
    t.clock.now += 61 * minute;
    expect((await uploadLogo(await signedIn('astrid'), makePng())).statusCode).toBe(200);
  });
});
