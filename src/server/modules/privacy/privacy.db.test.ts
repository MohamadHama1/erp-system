// Export and deletion against the test database (SPEC-privacy §4–§7, §13, §14, §16, T28):
// - every table belongs to exactly one handler;
// - a member's and the whole company's export: what's in them, and what never is (credentials,
//   another company's data); a fresh code first; every Owner emailed; the hourly limit;
// - a person's deletion: every outcome against the real rows, one transaction, not yourself,
//   signed out everywhere, the email free again;
// - the company's deletion: no rows left, the folder gone, members emailed, the address reserved,
//   other companies untouched;
// - Managers and Employees refused (the access sweep covers every role and route), and the time a
//   full export takes.
import { mkdtempSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { eq, getTableName, inArray, is } from 'drizzle-orm';
import { MySqlTable } from 'drizzle-orm/mysql-core';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { makePng } from '../../../../tests/fixtures/images.ts';
import { unzip } from '../../../../tests/fixtures/unzip.ts';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { workspaceSkeleton } from '../../../shared/identity/workspace-address.ts';
import type { ErasurePreview, Outcome } from '../../../shared/privacy/api.ts';
import { noticeSectionIds, type StaffNotice } from '../../../shared/privacy/notice.ts';
import * as schema from '../../db/schema/index.ts';
import {
  accounts,
  companies,
  companyProfiles,
  invitations,
  knownDevices,
  loginThrottles,
  memberships,
  notifications,
  passwordResetTokens,
  securityEvents,
  sessions,
  signupRequests,
  twoFactors,
  users,
  verifications,
} from '../../db/schema/index.ts';
import { deriveKey } from '../../security/keys.ts';
import { identityPersonalData } from '../identity/personal-data.ts';
import { hashLinkToken } from '../identity/tokens.ts';
import { throttleKeyFor } from '../identity/throttle.ts';
import { formerMember } from '../notifications/personal-data.ts';
import { eraseCompany, erasePerson } from './erasure.ts';
import { createPrivacyRegistry, tablesWithoutPersonalData } from './handlers.ts';
import { noticeSections } from './notice.ts';
import type { PersonalDataHandler } from './types.ts';

const workspace = 'nordvik-lund';
const other = 'bergmann-haustechnik';
const api = `/api/c/${workspace}`;
const day = 24 * 60 * 60_000;

// Made-up numbers that pass their checks (as company.db.test.ts uses).
const swedish = {
  name: 'Nordvik & Lund AB',
  street: 'Hamngatan 12',
  street2: '',
  postalCode: '11147',
  city: 'Stockholm',
  paymentTermsDays: 30,
  privacyContact: 'integritet@nordvik-lund.example',
  quoteNumbering: 'O-{YYYY}-{0001}',
  invoiceNumbering: 'F-{YYYY}-{0001}',
  taxNumber: '5591234561',
  vatNumber: 'SE559123456101',
  smallBusinessExempt: false,
  fSkatt: true,
  aktiebolag: true,
  seat: 'Stockholm',
};

let t: IdentityApp;
let storageDir: string;
let companyA: string;
let companyB: string;
const people = {} as Record<'astrid' | 'bo' | 'johan' | 'layla' | 'greta', Person>;
const membershipOf = {} as Record<keyof typeof people, string>;

beforeAll(async () => {
  storageDir = mkdtempSync(join(tmpdir(), 'erp-privacy-'));
  t = await createIdentityApp({ storageDir });
});

afterAll(async () => {
  await t.close();
  rmSync(storageDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await t.reset();
  companyA = await t.addCompany(workspace, 'Nordvik & Lund AB');
  companyB = await t.addCompany(other, 'Bergmann Haustechnik GmbH', 'DE');
  // The real skeletons, as sign-up stores them, so the reservation is checked as it works.
  for (const [id, slug] of [
    [companyA, workspace],
    [companyB, other],
  ] as const) {
    await t.db
      .update(companies)
      .set({ slugSkeleton: workspaceSkeleton(slug) })
      .where(eq(companies.id, id));
  }
  const add = async (
    key: keyof typeof people,
    name: string,
    email: string,
    company: string,
    role: 'owner' | 'manager' | 'employee',
  ) => {
    people[key] = await t.addPerson(name, email);
    membershipOf[key] = await t.addMember(company, people[key].id, role);
  };
  await add('astrid', 'Astrid Lindqvist', 'astrid@nordvik-lund.example', companyA, 'owner');
  await add('bo', 'Bo Sjöberg', 'bo@nordvik-lund.example', companyA, 'owner');
  await add('johan', 'Johan Ek', 'johan@nordvik-lund.example', companyA, 'manager');
  await add('layla', 'Layla Haddad', 'layla@nordvik-lund.example', companyA, 'employee');
  await add('greta', 'Greta Bergmann', 'greta@bergmann-haustechnik.example', companyB, 'owner');
  await t.db.update(users).set({ emailLanguage: 'sv' }).where(eq(users.id, people.bo.id));
});

async function signedIn(key: keyof typeof people, reauth = false): Promise<string> {
  const ws = key === 'greta' ? other : workspace;
  const session = await t.signIn(ws, people[key]);
  if (reauth) await t.reauthenticate(ws, session, people[key]);
  return session;
}

const exportOf = (session: string, payload: object) =>
  t.request('POST', `${api}/privacy/export`, { cookies: [session], payload });

const filesOf = (res: LightMyRequestResponse) => unzip(res.rawPayload);

/** Every file in an export, as one text, to search it. */
const allText = (res: LightMyRequestResponse) =>
  [...filesOf(res).values()].map((file) => file.data.toString('utf8')).join('\n');

const csvRows = (res: LightMyRequestResponse, name: string) =>
  (filesOf(res).get(name)?.data.toString('utf8') ?? '').replace('\uFEFF', '').trim().split('\r\n');

/** A notification as T26 stores them. */
async function notification(companyId: string, userId: string, actorUserId: string | null) {
  const at = new Date(t.clock.now);
  await t.db.insert(notifications).values({
    id: randomUUID(),
    companyId,
    userId,
    type: 'member.joined',
    subjectKind: 'member',
    subjectId: randomUUID(),
    actorUserId,
    params: { role: 'employee' },
    createdAt: at,
    updatedAt: at,
  });
}

/** Every credential the database holds for these people, which no export may contain. */
async function credentialsOf(userIds: string[]): Promise<string[]> {
  const found = [
    ...(await t.db.select().from(accounts).where(inArray(accounts.userId, userIds))).map(
      (row) => row.password ?? '',
    ),
    ...(await t.db.select().from(twoFactors).where(inArray(twoFactors.userId, userIds))).flatMap(
      (row) => [row.secret, row.backupCodes],
    ),
    ...(await t.db.select().from(sessions).where(inArray(sessions.userId, userIds))).map(
      (row) => row.token,
    ),
    ...(await t.db.select().from(invitations)).map((row) => row.tokenHash),
    ...(await t.db.select().from(passwordResetTokens)).map((row) => row.tokenHash),
    ...(await t.db.select().from(knownDevices)).map((row) => row.tokenHash),
  ];
  return found.filter((value) => value.length >= 16);
}

/** Every row of every table in the schema, to compare before and after. */
async function everyRow(): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const value of Object.values(schema)) {
    if (!is(value, MySqlTable)) continue;
    out[getTableName(value)] = await t.db.select().from(value);
  }
  return out;
}

const personalData = () =>
  identityPersonalData({
    db: t.db,
    throttleKey: deriveKey(t.config.cookieSecret, 'login-throttle'),
  });

describe('the handlers (§4)', () => {
  it('give every table in the schema to exactly one module, or to the short list without personal data', () => {
    const registry = createPrivacyRegistry(t.config, personalData().handler);
    const owned = registry.tables();
    const all: string[] = Object.values(schema)
      .filter((value) => is(value, MySqlTable))
      .map((table) => getTableName(table));
    const exempt: readonly string[] = tablesWithoutPersonalData;
    expect(all.filter((name) => !owned.has(name) && !exempt.includes(name))).toEqual([]);
    expect([...owned.keys()].filter((name) => exempt.includes(name))).toEqual([]);
    expect(exempt.filter((name) => !all.includes(name))).toEqual([]);
  });

  it('refuse a table claimed twice', () => {
    const registry = createPrivacyRegistry(t.config, personalData().handler);
    const greedy: PersonalDataHandler = {
      module: 'greedy',
      tables: [users],
      noticeSections: [],
      exportCompany: () => Promise.resolve(),
      exportPerson: () => Promise.resolve(),
      describeErasure: () => Promise.resolve([]),
      erasePerson: () => Promise.resolve([]),
      eraseCompany: () => Promise.resolve(),
    };
    expect(() => registry.register(greedy)).toThrow(/users belongs to identity/);
    expect(() =>
      registry.register({ ...greedy, tables: [], noticeSections: ['identity.account'] }),
    ).toThrow(/identity.account belongs to identity/);
  });

  it('name every section of the staff notice between them (§8.2)', () => {
    const registry = createPrivacyRegistry(t.config, personalData().handler);
    expect(noticeSections(registry)).toEqual([...noticeSectionIds]);
  });
});

describe('exports (§5)', () => {
  it('give a member’s data, and nobody else’s, after a fresh code', async () => {
    await notification(companyA, people.layla.id, people.astrid.id);
    await notification(companyA, people.johan.id, people.layla.id);
    const laylaSession = await signedIn('layla');
    const owner = await signedIn('astrid');
    const payload = { scope: 'member', memberId: membershipOf.layla, language: 'sv' };

    const refused = await exportOf(owner, payload);
    expect([refused.statusCode, refused.json<{ error: { code: string } }>().error.code]).toEqual([
      403,
      'REAUTH_REQUIRED',
    ]);
    expect(t.events('privacy_exported')).toEqual([]);

    await t.reauthenticate(workspace, owner, people.astrid);
    const res = await exportOf(owner, payload);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/zip');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-disposition']).toMatch(
      new RegExp(
        `^inline; filename="erp-system-${workspace}-member-${people.layla.id.slice(0, 8)}-\\d{4}-\\d{2}-\\d{2}\\.zip"$`,
      ),
    );
    const files = filesOf(res);
    expect([...files.keys()]).toEqual([
      'identity/members.json',
      'identity/members.csv',
      'identity/sessions.csv',
      'identity/sign-in-places.csv',
      'identity/invitations.csv',
      'identity/security-log.csv',
      'notifications/notifications.csv',
      'customers/notes-written.csv',
      'staff/profile.json',
      'staff/leave.json',
      'staff/leave-adjustments.json',
      'tasks/projects.json',
      'tasks/tasks.json',
      'tasks/comments-written.csv',
      'sales/invoices-worked-on.csv',
      'sales/quotes-worked-on.csv',
      'calendar/appointments.json',
      'finance/expenses.json',
      'README.txt',
      'manifest.json',
    ]);
    expect(csvRows(res, 'identity/members.csv').slice(1)).toEqual([
      expect.stringContaining(
        `${people.layla.id},Layla Haddad,layla@nordvik-lund.example,employee,active`,
      ),
    ]);
    expect(csvRows(res, 'identity/sessions.csv')).toHaveLength(2);
    // Her own sign-in is in the log; the notification she received, not the one she caused.
    expect(csvRows(res, 'identity/security-log.csv').join()).toContain('login_succeeded');
    const received = csvRows(res, 'notifications/notifications.csv').slice(1);
    expect(received).toEqual([expect.stringContaining(people.layla.id)]);
    expect(received[0]).not.toContain(people.johan.id);
    const text = allText(res);
    for (const name of ['Astrid Lindqvist', 'johan@nordvik-lund.example', 'Greta', 'Bergmann']) {
      expect(text).not.toContain(name);
    }
    for (const secret of await credentialsOf([people.layla.id])) expect(text).not.toContain(secret);
    expect(files.get('README.txt')?.data.toString('utf8')).toContain('Uppgifterna om Layla Haddad');
    // Logged with whom it was about; no email for one person's export.
    const [event] = await t.stored('privacy_exported');
    expect(event).toMatchObject({
      outcome: 'succeeded',
      userId: people.astrid.id,
      targetUserId: people.layla.id,
      details: { scope: 'member' },
    });
    expect(t.mailer.sent.filter((mail) => mail.subject.includes('export'))).toEqual([]);
    expect(laylaSession).not.toBe('');
  });

  it('give the whole company, decrypted, with the logo, and email every Owner', async () => {
    const owner = await signedIn('astrid', true);
    await signedIn('greta');
    expect(
      (await t.request('PUT', `${api}/company`, { cookies: [owner], payload: swedish })).statusCode,
    ).toBe(200);
    const png = makePng();
    const upload = await t.request('PUT', `${api}/company/logo`, {
      cookies: [owner],
      body: png,
      contentType: 'image/png',
    });
    expect(upload.statusCode).toBe(200);
    await notification(companyA, people.bo.id, people.astrid.id);
    await notification(companyB, people.greta.id, null);
    t.mailer.sent.length = 0;

    const res = await exportOf(owner, { scope: 'company', language: 'en' });
    expect(res.statusCode).toBe(200);
    const files = filesOf(res);
    expect([...files.keys()]).toEqual([
      'identity/members.json',
      'identity/members.csv',
      'identity/sessions.csv',
      'identity/sign-in-places.csv',
      'identity/invitations.csv',
      'identity/security-log.csv',
      'notifications/notifications.csv',
      'files/company/logo.png',
      'company/profile.json',
      'customers/customers.json',
      'customers/customers.csv',
      'customers/notes.csv',
      'staff/profiles.json',
      'staff/profiles.csv',
      'staff/leave.json',
      'staff/leave.csv',
      'staff/leave-adjustments.json',
      'staff/leave-adjustments.csv',
      'tasks/projects.json',
      'tasks/projects.csv',
      'tasks/project-members.csv',
      'tasks/tasks.json',
      'tasks/tasks.csv',
      'tasks/comments.json',
      'tasks/comments.csv',
      'sales/quotes.json',
      'sales/quotes.csv',
      'sales/quote-lines.csv',
      'sales/invoices.json',
      'sales/invoices.csv',
      'sales/invoice-lines.csv',
      'calendar/appointments.json',
      'calendar/appointments.csv',
      'calendar/appointment-people.csv',
      'finance/expenses.json',
      'finance/expenses.csv',
      'README.txt',
      'manifest.json',
    ]);
    expect(csvRows(res, 'identity/members.csv')).toHaveLength(5);
    const profile = JSON.parse(
      files.get('company/profile.json')?.data.toString('utf8') ?? '{}',
    ) as {
      profile: { taxNumber: string; vatNumber: string };
      logo: string;
    };
    expect(profile).toMatchObject({
      profile: { taxNumber: '559123-4561', vatNumber: 'SE559123456101' },
      logo: 'files/company/logo.png',
    });
    // The stored logo is the cleaned copy the upload kept.
    expect(files.get('files/company/logo.png')?.data.subarray(0, 8)).toEqual(png.subarray(0, 8));

    const text = allText(res);
    for (const name of ['Greta', 'Bergmann', companyB, people.greta.id]) {
      expect(text).not.toContain(name);
    }
    const ids = [people.astrid.id, people.bo.id, people.johan.id, people.layla.id];
    for (const secret of await credentialsOf(ids)) expect(text).not.toContain(secret);
    const [row] = await t.db
      .select()
      .from(companyProfiles)
      .where(eq(companyProfiles.companyId, companyA));
    expect(text).not.toContain(row?.taxNumber ?? 'missing');

    // Every Owner hears of it, in their own language; nobody else does.
    expect(t.mailer.sent.map((mail) => [mail.to, mail.subject]).sort()).toEqual([
      [
        'astrid@nordvik-lund.example',
        'Security alert: all of Nordvik & Lund AB’s data was exported',
      ],
      [
        'bo@nordvik-lund.example',
        'Säkerhetsvarning: alla uppgifter för Nordvik & Lund AB har exporterats',
      ],
    ]);
    expect(t.mailer.sent[0]?.text).toContain('Astrid Lindqvist');
    const [event] = await t.stored('privacy_exported');
    expect(event).toMatchObject({ companyId: companyA, details: { scope: 'company' } });
  });

  it('allow 10 an hour per company, then answer 429 and log it', async () => {
    const owner = await signedIn('astrid', true);
    for (let i = 0; i < 10; i += 1) {
      expect((await exportOf(owner, { scope: 'company', language: 'en' })).statusCode).toBe(200);
    }
    const eleventh = await exportOf(owner, { scope: 'company', language: 'en' });
    expect(eleventh.statusCode).toBe(429);
    expect(Number(eleventh.headers['retry-after'])).toBeGreaterThan(0);
    expect(t.events('rate_limit_exceeded').join()).toContain('"limit":"privacy-exports"');
    expect(await t.stored('privacy_exported')).toHaveLength(10);
  });

  it('answer 404 for another company’s member', async () => {
    const owner = await signedIn('astrid', true);
    const res = await exportOf(owner, {
      scope: 'member',
      memberId: membershipOf.greta,
      language: 'en',
    });
    expect(res.statusCode).toBe(404);
  });

  it('refuse a Manager and an Employee with a logged 403', async () => {
    for (const key of ['johan', 'layla'] as const) {
      const session = await signedIn(key);
      const res = await exportOf(session, { scope: 'company', language: 'en' });
      expect(res.statusCode).toBe(403);
    }
    expect(t.events('access_denied').join()).toContain('"permission":"privacy:export"');
    expect(t.events('privacy_exported')).toEqual([]);
  });

  it('finish a full export of a busy company in under 5 seconds', async () => {
    const owner = await signedIn('astrid', true);
    const png = makePng({ width: 512, height: 512 });
    await t.request('PUT', `${api}/company/logo`, {
      cookies: [owner],
      body: png,
      contentType: 'image/png',
    });
    for (let i = 0; i < 40; i += 1) {
      const person = await t.addPerson(`Demo Person ${i}`, `demo${i}@nordvik-lund.example`, {
        twoFactor: false,
      });
      await t.addMember(companyA, person.id, 'employee');
      for (let n = 0; n < 10; n += 1) await notification(companyA, person.id, people.astrid.id);
    }
    const started = performance.now();
    const res = await exportOf(owner, { scope: 'company', language: 'de' });
    const took = performance.now() - started;
    expect(res.statusCode).toBe(200);
    expect(csvRows(res, 'notifications/notifications.csv')).toHaveLength(401);
    expect(took).toBeLessThan(5000);
  });
});

describe('deleting a person (§6)', () => {
  /** Layla with a row in every table a person can have rows in. */
  async function laylaEverywhere() {
    const session = await signedIn('layla');
    const at = new Date(t.clock.now);
    await t.db.insert(passwordResetTokens).values({
      id: randomUUID(),
      userId: people.layla.id,
      tokenHash: 'a'.repeat(64),
      expiresAt: new Date(t.clock.now + 30 * 60_000),
      createdAt: at,
    });
    await t.db.insert(verifications).values({
      id: randomUUID(),
      identifier: 'two-factor-step',
      value: people.layla.id,
      expiresAt: new Date(t.clock.now + 10 * 60_000),
      createdAt: at,
      updatedAt: at,
    });
    await notification(companyA, people.layla.id, people.astrid.id);
    await notification(companyA, people.layla.id, null);
    await notification(companyA, people.johan.id, people.layla.id);
    // A sign-up she started with the same email, and failed sign-ins counted for it.
    await t.db.insert(signupRequests).values({
      id: randomUUID(),
      email: 'layla@nordvik-lund.example',
      tokenHash: 'c'.repeat(64),
      companyName: 'Haddad Design',
      slug: 'haddad-design',
      country: 'SE',
      ownerName: 'Layla Haddad',
      passwordHash: 'not-a-real-hash',
      language: 'en',
      expiresAt: new Date(t.clock.now + day),
      createdAt: at,
    });
    await t.db.insert(loginThrottles).values({
      key: laylaThrottleKey(),
      failures: 3,
      lastFailureAt: at,
    });
    return session;
  }

  const laylaThrottleKey = () =>
    throttleKeyFor(
      deriveKey(t.config.cookieSecret, 'login-throttle'),
      'layla@nordvik-lund.example',
    );

  const preview = (session: string, key: keyof typeof people = 'layla') =>
    t.request('GET', `${api}/privacy/members/${membershipOf[key]}/erasure`, {
      cookies: [session],
    });
  const erase = (session: string, email: string, key: keyof typeof people = 'layla') =>
    t.request('POST', `${api}/privacy/members/${membershipOf[key]}/erase`, {
      cookies: [session],
      payload: { email },
    });

  it('shows what will be deleted, anonymised and kept, and until when', async () => {
    await laylaEverywhere();
    const owner = await signedIn('astrid');
    const res = await preview(owner);
    expect(res.statusCode).toBe(200);
    const body = res.json<ErasurePreview>();
    expect(body).toMatchObject({ name: 'Layla Haddad', email: 'layla@nordvik-lund.example' });
    const by = (action: Outcome['action']) =>
      body.outcomes.filter((o) => o.action === action).map((o) => [o.table, o.rows]);
    expect(by('deleted')).toEqual([
      ['notifications', 2],
      ['users', 1],
      ['accounts', 1],
      ['two_factors', 1],
      ['sessions', 1],
      ['memberships', 1],
      ['password_reset_tokens', 1],
      ['signup_requests', 1],
      ['verifications', 1],
    ]);
    expect(by('anonymised')).toEqual([['notifications', 1]]);
    const kept = body.outcomes.find((o) => o.action === 'kept');
    expect(kept).toMatchObject({ table: 'security_events', why: 'security-log' });
    const until = new Date(t.clock.now + 90 * day).toISOString().slice(0, 10);
    expect(kept?.action === 'kept' ? kept.until : '').toBe(until);
  });

  it('deletes them from every table, signs them out everywhere, and frees their email', async () => {
    const laylaSession = await laylaEverywhere();
    // Layla's invitation to someone else stays, and still works.
    const invitationId = randomUUID();
    await t.db
      .update(memberships)
      .set({ role: 'owner' })
      .where(eq(memberships.userId, people.layla.id));
    await t.db.insert(invitations).values({
      id: invitationId,
      companyId: companyA,
      email: 'new@nordvik-lund.example',
      role: 'employee',
      tokenHash: 'b'.repeat(64),
      invitedBy: people.layla.id,
      language: 'en',
      expiresAt: new Date(t.clock.now + 7 * day),
      createdAt: new Date(t.clock.now),
    });
    const owner = await signedIn('astrid', true);

    const wrong = await erase(owner, 'someone@nordvik-lund.example');
    expect(wrong.statusCode).toBe(422);
    expect(wrong.json<{ error: { fields: unknown } }>().error.fields).toEqual({
      'body.email': 'mismatch',
    });

    const res = await erase(owner, '  Layla@Nordvik-Lund.example ');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ name: 'Layla Haddad' });

    const id = people.layla.id;
    for (const [table, column] of [
      [users, users.id],
      [accounts, accounts.userId],
      [twoFactors, twoFactors.userId],
      [sessions, sessions.userId],
      [memberships, memberships.userId],
      [knownDevices, knownDevices.userId],
      [passwordResetTokens, passwordResetTokens.userId],
      [verifications, verifications.value],
      [notifications, notifications.userId],
    ] as const) {
      expect([getTableName(table), await t.db.$count(table, eq(column, id))]).toEqual([
        getTableName(table),
        0,
      ]);
    }
    expect(
      await t.db.$count(signupRequests, eq(signupRequests.email, 'layla@nordvik-lund.example')),
    ).toBe(0);
    expect(await t.db.$count(loginThrottles, eq(loginThrottles.key, laylaThrottleKey()))).toBe(0);
    const [caused] = await t.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, people.johan.id));
    expect(caused?.actorUserId).toBe(formerMember);
    const [invitation] = await t.db
      .select()
      .from(invitations)
      .where(eq(invitations.id, invitationId));
    expect(invitation?.invitedBy).toBeNull();
    // The security log keeps its entries about her, unchanged, until they're 90 days old.
    expect(await t.db.$count(securityEvents, eq(securityEvents.userId, id))).toBeGreaterThan(0);

    // Signed out everywhere.
    expect((await t.request('GET', `${api}/session`, { cookies: [laylaSession] })).statusCode).toBe(
      401,
    );
    // Her email is free: she can be invited again.
    const again = await t.request('POST', `${api}/invitations`, {
      cookies: [owner],
      payload: { email: 'layla@nordvik-lund.example', role: 'employee', language: 'en' },
    });
    expect(again.statusCode).toBe(201);
    // The members page shows the invitation she sent as from a former member.
    const list = await t.request('GET', `${api}/members`, { cookies: [owner] });
    expect(
      list.json<{ invitations: { email: string; invitedBy: string | null }[] }>().invitations,
    ).toContainEqual(
      expect.objectContaining({ email: 'new@nordvik-lund.example', invitedBy: null }),
    );

    const [event] = await t.stored('privacy_person_deleted');
    expect(event).toMatchObject({
      outcome: 'succeeded',
      userId: people.astrid.id,
      companyId: companyA,
      targetUserId: id,
      details: { email: 'l***@nordvik-lund.example' },
    });
  });

  it('needs a fresh code, and a code doesn’t skip the typed email', async () => {
    const owner = await signedIn('astrid');
    const res = await erase(owner, 'layla@nordvik-lund.example');
    expect([res.statusCode, res.json<{ error: { code: string } }>().error.code]).toEqual([
      403,
      'REAUTH_REQUIRED',
    ]);
    expect(await t.db.$count(users, eq(users.id, people.layla.id))).toBe(1);
  });

  it('refuses deleting yourself', async () => {
    const owner = await signedIn('astrid', true);
    for (const res of [
      await preview(owner, 'astrid'),
      await erase(owner, 'astrid@nordvik-lund.example', 'astrid'),
    ]) {
      expect([res.statusCode, res.json<{ error: { code: string } }>().error.code]).toEqual([
        403,
        'CANNOT_DELETE_OWN',
      ]);
    }
    expect(await t.db.$count(users, eq(users.id, people.astrid.id))).toBe(1);
  });

  it('lets one Owner delete another, who then can’t act', async () => {
    const bo = await signedIn('bo', true);
    const astrid = await signedIn('astrid', true);
    expect((await erase(astrid, 'bo@nordvik-lund.example', 'bo')).statusCode).toBe(200);
    const res = await erase(bo, 'astrid@nordvik-lund.example', 'astrid');
    expect(res.statusCode).toBe(401);
    expect(await t.db.$count(users, eq(users.id, people.astrid.id))).toBe(1);
  });

  it('answers 404 for another company’s member, and refuses a Manager', async () => {
    const owner = await signedIn('astrid', true);
    expect((await erase(owner, 'greta@bergmann-haustechnik.example', 'greta')).statusCode).toBe(
      404,
    );
    const manager = await signedIn('johan');
    expect((await preview(manager)).statusCode).toBe(403);
    expect((await erase(manager, 'layla@nordvik-lund.example')).statusCode).toBe(403);
    expect(t.events('access_denied').join()).toContain('"permission":"privacy:delete"');
    expect(await t.db.$count(users)).toBe(5);
  });

  it('allows 20 an hour per company', async () => {
    const owner = await signedIn('astrid', true);
    for (let i = 0; i < 20; i += 1) {
      const person = await t.addPerson(`Temp ${i}`, `temp${i}@nordvik-lund.example`, {
        twoFactor: false,
      });
      const membership = await t.addMember(companyA, person.id, 'employee');
      const res = await t.request('POST', `${api}/privacy/members/${membership}/erase`, {
        cookies: [owner],
        payload: { email: person.email },
      });
      expect(res.statusCode).toBe(200);
    }
    const res = await erase(owner, 'layla@nordvik-lund.example');
    expect(res.statusCode).toBe(429);
    expect(t.events('rate_limit_exceeded').join()).toContain('"limit":"privacy-deletions"');
  });

  // The database refuses a transaction that meets a row changed since it began. The deletion then
  // runs again from the start. A sign-in she begins meanwhile goes too.
  it('runs again when the person uses the app at the same moment', async () => {
    await laylaEverywhere();
    const { handler, erasureTransaction } = personalData();
    let runs = 0;
    const interrupted: PersonalDataHandler = {
      ...handler,
      async erasePerson(ctx, subject) {
        runs += 1;
        if (runs === 1) {
          const at = new Date(t.clock.now);
          const times = { expiresAt: at, createdAt: at, updatedAt: at };
          await t.db
            .update(sessions)
            .set({ lastSeenAt: new Date(t.clock.now + 60_000) })
            .where(eq(sessions.userId, people.layla.id));
          await t.db.insert(verifications).values([
            { ...times, id: randomUUID(), identifier: '2fa-hers', value: people.layla.id },
            { ...times, id: randomUUID(), identifier: '2fa-other', value: people.greta.id },
          ]);
        }
        return handler.erasePerson(ctx, subject);
      },
    };
    const { result, leftovers } = await erasePerson(
      createPrivacyRegistry(t.config, interrupted),
      erasureTransaction,
      {
        companyId: companyA,
        actorUserId: people.astrid.id,
        subject: { kind: 'member', userId: people.layla.id },
        isThere: () => Promise.resolve(true),
        now: new Date(t.clock.now),
      },
    ).then((done) => ({ result: done.ok, leftovers: done.ok ? done.leftovers : undefined }));
    expect({ result, leftovers, runs }).toEqual({ result: true, leftovers: [], runs: 2 });
    expect(await t.db.$count(users, eq(users.id, people.layla.id))).toBe(0);
    expect(await t.db.$count(sessions, eq(sessions.userId, people.layla.id))).toBe(0);
    expect(await t.db.$count(verifications, eq(verifications.value, people.layla.id))).toBe(0);
    expect(await t.db.$count(verifications, eq(verifications.value, people.greta.id))).toBe(1);
  });

  it('happens all at once or not at all: a handler that fails leaves every table as it was', async () => {
    await laylaEverywhere();
    const { handler, erasureTransaction } = personalData();
    const failing: PersonalDataHandler = {
      ...handler,
      async erasePerson(ctx, subject) {
        await handler.erasePerson(ctx, subject);
        throw new Error('the database went away');
      },
    };
    const registry = createPrivacyRegistry(t.config, failing);
    const before = await everyRow();
    await expect(
      erasePerson(registry, erasureTransaction, {
        companyId: companyA,
        actorUserId: people.astrid.id,
        subject: { kind: 'member', userId: people.layla.id },
        isThere: () => Promise.resolve(true),
        now: new Date(t.clock.now),
      }),
    ).rejects.toThrow('the database went away');
    expect(await everyRow()).toEqual(before);
  });
});

describe('deleting the company (§7)', () => {
  const remove = (session: string, payload: object) =>
    t.request('POST', `${api}/privacy/company/delete`, { cookies: [session], payload });

  it('deletes every row it has and its files, emails every member first, and reserves its address', async () => {
    const owner = await signedIn('astrid', true);
    const greta = await signedIn('greta');
    const layla = await signedIn('layla');
    await t.request('PUT', `${api}/company`, { cookies: [owner], payload: swedish });
    await t.request('PUT', `${api}/company/logo`, {
      cookies: [owner],
      body: makePng(),
      contentType: 'image/png',
    });
    await notification(companyA, people.layla.id, people.astrid.id);
    await notification(companyB, people.greta.id, null);
    await t.request('POST', `${api}/invitations`, {
      cookies: [owner],
      payload: { email: 'new@nordvik-lund.example', role: 'employee', language: 'en' },
    });
    expect(existsSync(join(storageDir, 'uploads', 'company', companyA))).toBe(true);
    const bBefore = {
      memberships: await t.db.select().from(memberships).where(eq(memberships.companyId, companyB)),
      notifications: await t.db
        .select()
        .from(notifications)
        .where(eq(notifications.companyId, companyB)),
      users: await t.db.select().from(users).where(eq(users.id, people.greta.id)),
      company: await t.db.select().from(companies).where(eq(companies.id, companyB)),
    };
    t.mailer.sent.length = 0;

    const mismatch = await remove(owner, { workspace: 'nordvik-iund', exported: true });
    expect(mismatch.statusCode).toBe(422);
    expect((await remove(owner, { workspace, exported: false })).statusCode).toBe(422);

    const res = await remove(owner, { workspace: ' Nordvik-Lund ', exported: true });
    expect(res.statusCode).toBe(204);
    expect(String(res.headers['set-cookie'])).toMatch(/erp_session=;/);

    // Every member was told, in their language.
    expect(t.mailer.sent.map((mail) => mail.to).sort()).toEqual([
      'astrid@nordvik-lund.example',
      'bo@nordvik-lund.example',
      'johan@nordvik-lund.example',
      'layla@nordvik-lund.example',
    ]);
    expect(t.mailer.sent.find((mail) => mail.to.startsWith('bo@'))?.subject).toBe(
      'Nordvik & Lund AB har raderats från ERP System',
    );

    // Nothing of company A is left, but the security log's entries, which age out.
    for (const table of [memberships, sessions, invitations, notifications, companyProfiles]) {
      expect([
        getTableName(table),
        await t.db.$count(table, eq(table.companyId, companyA)),
      ]).toEqual([getTableName(table), 0]);
    }
    expect(await t.db.$count(companies, eq(companies.id, companyA))).toBe(0);
    const ids = [people.astrid.id, people.bo.id, people.johan.id, people.layla.id];
    for (const table of [accounts, twoFactors, knownDevices]) {
      expect(await t.db.$count(table, inArray(table.userId, ids))).toBe(0);
    }
    expect(await t.db.$count(users, inArray(users.id, ids))).toBe(0);
    expect(existsSync(join(storageDir, 'uploads', 'company', companyA))).toBe(false);
    expect(
      await t.db.$count(securityEvents, eq(securityEvents.companyId, companyA)),
    ).toBeGreaterThan(0);

    // Company B is untouched, and its people still sign in.
    expect({
      memberships: await t.db.select().from(memberships).where(eq(memberships.companyId, companyB)),
      notifications: await t.db
        .select()
        .from(notifications)
        .where(eq(notifications.companyId, companyB)),
      users: await t.db.select().from(users).where(eq(users.id, people.greta.id)),
      company: await t.db.select().from(companies).where(eq(companies.id, companyB)),
    }).toEqual(bBefore);
    expect(
      (await t.request('GET', `/api/c/${other}/session`, { cookies: [greta] })).statusCode,
    ).toBe(200);
    expect((await t.request('GET', `${api}/session`, { cookies: [layla] })).statusCode).toBe(401);

    // The address and its look-alikes stay reserved for 90 days.
    const status = async (address: string) =>
      (await t.request('GET', `/api/workspaces/available?address=${address}`)).json<{
        status: string;
      }>().status;
    expect(await status(workspace)).toBe('taken');
    expect(await status('nordvik-iund')).toBe('taken');
    t.clock.now += 91 * day;
    expect(await status(workspace)).toBe('free');

    const [event] = await t.stored('privacy_company_deleted');
    expect(event).toMatchObject({ userId: people.astrid.id, companyId: companyA });
    expect(readdirSync(join(storageDir, 'uploads', 'company'))).not.toContain(companyA);
  });

  it('needs a fresh code, and refuses a Manager', async () => {
    const owner = await signedIn('astrid');
    const res = await remove(owner, { workspace, exported: true });
    expect([res.statusCode, res.json<{ error: { code: string } }>().error.code]).toEqual([
      403,
      'REAUTH_REQUIRED',
    ]);
    const manager = await signedIn('johan');
    expect((await remove(manager, { workspace, exported: true })).statusCode).toBe(403);
    expect(t.mailer.sent.filter((mail) => mail.subject.includes('deleted'))).toEqual([]);
    expect(await t.db.$count(companies, eq(companies.id, companyA))).toBe(1);
  });

  it('happens all at once or not at all, files included', async () => {
    const owner = await signedIn('astrid', true);
    await t.request('PUT', `${api}/company/logo`, {
      cookies: [owner],
      body: makePng(),
      contentType: 'image/png',
    });
    const { handler, erasureTransaction } = personalData();
    const failing: PersonalDataHandler = {
      ...handler,
      async eraseCompany(ctx) {
        await handler.eraseCompany(ctx);
        throw new Error('the database went away');
      },
    };
    const registry = createPrivacyRegistry(t.config, failing);
    const before = await everyRow();
    await expect(
      eraseCompany(registry, erasureTransaction, {
        companyId: companyA,
        now: new Date(t.clock.now),
      }),
    ).rejects.toThrow('the database went away');
    expect(await everyRow()).toEqual(before);
    expect(existsSync(join(storageDir, 'uploads', 'company', companyA))).toBe(true);
  });
});

describe('the staff notice (§8.2, T29)', () => {
  const notice = (session: string, ws = workspace) =>
    t.request('GET', `/api/c/${ws}/privacy/notice`, { cookies: [session] });

  /** An invitation to company A, as identity stores it, and the token its link carries. */
  async function invitationLink(expiresInDays = 7) {
    const token = randomUUID().replaceAll('-', '').padEnd(43, 'x');
    await t.db.insert(invitations).values({
      id: randomUUID(),
      companyId: companyA,
      email: 'new@nordvik-lund.example',
      role: 'employee',
      tokenHash: hashLinkToken(token),
      invitedBy: people.astrid.id,
      language: 'en',
      expiresAt: new Date(t.clock.now + expiresInDays * day),
      createdAt: new Date(t.clock.now),
    });
    return token;
  }

  it('shows every member the company, its contact and IMY, with no ID numbers', async () => {
    const owner = await signedIn('astrid', true);
    await t.request('PUT', `${api}/company`, { cookies: [owner], payload: swedish });
    for (const key of ['astrid', 'johan', 'layla'] as const) {
      const res = await notice(await signedIn(key));
      expect([key, res.statusCode, res.headers['cache-control']]).toEqual([key, 200, 'no-store']);
      expect(res.json<StaffNotice>()).toEqual({
        company: {
          name: 'Nordvik & Lund AB',
          address: ['Hamngatan 12', '111 47 Stockholm'],
          privacyContact: 'integritet@nordvik-lund.example',
        },
        country: 'SE',
        languages: ['sv', 'en'],
        authority: {
          name: 'Integritetsskyddsmyndigheten (IMY)',
          address: ['Box 8114', '104 20 Stockholm'],
          url: 'https://www.imy.se/',
        },
        authorityList: 'https://www.imy.se/om-oss/kontakta-oss/',
        sections: [...noticeSectionIds],
      });
      expect(res.body).not.toMatch(/5591234561|SE559123456101/);
    }
  });

  it('works before the company details are saved, with nothing made up', async () => {
    const res = await notice(await signedIn('layla'));
    expect(res.json<StaffNotice>().company).toEqual({
      name: 'Nordvik & Lund AB',
      address: [],
      privacyContact: null,
    });
  });

  it('sends a German company to its state’s authority, and to the list without a state', async () => {
    const greta = await signedIn('greta');
    const withoutState = (await notice(greta, other)).json<StaffNotice>();
    expect(withoutState).toMatchObject({ country: 'DE', languages: ['de', 'en'], authority: null });
    expect(withoutState.authorityList).toContain('datenschutzkonferenz-online.de');

    await t.db.insert(companyProfiles).values({
      id: randomUUID(),
      companyId: companyB,
      street: 'Lindenstraße 4',
      postalCode: '50667',
      city: 'Köln',
      paymentTermsDays: 14,
      quoteNumbering: 'AN-{YYYY}-{0001}',
      invoiceNumbering: 'RE-{YYYY}-{0001}',
      smallBusinessExempt: false,
      fSkatt: false,
      state: 'NW',
      directors: ['Greta Bergmann'],
      createdAt: new Date(t.clock.now),
      updatedAt: new Date(t.clock.now),
    });
    const withState = (await notice(greta, other)).json<StaffNotice>();
    expect(withState.company.address).toEqual(['Lindenstraße 4', '50667 Köln']);
    expect(withState.authority?.name).toBe(
      'Landesbeauftragte für Datenschutz und Informationsfreiheit Nordrhein-Westfalen',
    );
  });

  it('refuses a signed-out request', async () => {
    expect((await t.request('GET', `${api}/privacy/notice`)).statusCode).toBe(401);
  });

  it('shows the invited person the company’s notice through their link, and nothing else', async () => {
    const token = await invitationLink();
    const res = await t.request('POST', '/api/invitations/notice', { payload: { token } });
    expect([res.statusCode, res.headers['cache-control']]).toEqual([200, 'no-store']);
    const own = await notice(await signedIn('layla'));
    expect(res.json()).toEqual(own.json());
  });

  it('answers a link that doesn’t work as the lookup does, and logs it without the token', async () => {
    const expired = await invitationLink(-1);
    for (const token of ['x'.repeat(43), expired]) {
      const res = await t.request('POST', '/api/invitations/notice', { payload: { token } });
      expect([res.statusCode, res.json<{ error: { code: string } }>().error.code]).toEqual([
        410,
        'LINK_INVALID',
      ]);
      expect(res.body).not.toContain('Nordvik');
    }
    expect(t.events('invitation_link_invalid')).toHaveLength(2);
    expect(t.logText()).not.toContain(expired);
  });

  it('shares the invitation lookup’s 10 per 15 minutes per IP (§13, RATE-1)', async () => {
    // Production's store: the test app's in-memory one keeps a count per route.
    const shared = await createIdentityApp({ storageDir, databaseLimits: true });
    try {
      const token = await invitationLink();
      const ip = '10.99.0.1';
      const post = (path: string) =>
        shared.request('POST', `/api/invitations/${path}`, { payload: { token }, ip });
      for (let n = 0; n < 5; n += 1) {
        expect([(await post('lookup')).statusCode, (await post('notice')).statusCode]).toEqual([
          200, 200,
        ]);
      }
      expect([(await post('lookup')).statusCode, (await post('notice')).statusCode]).toEqual([
        429, 429,
      ]);
    } finally {
      await shared.close();
    }
  });
});
