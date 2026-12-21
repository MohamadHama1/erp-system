// Where Owners sign in from (LOG-3, T24): their devices, by a cookie whose hash alone is stored,
// and their countries, from DB-IP's data. A new device or country emails the Owner, except the
// first of each. Managers and Employees are never tracked.
import { createHash } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { knownDevices, ownerCountries, securityEvents, users } from '../../db/schema/index.ts';
import {
  createIdentityApp,
  testPassword,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { loadConfig } from '../../config/env.ts';
import { identityRetention } from './retention.ts';
import { deviceCookieName, deviceDays, devicesPerOwner } from './sign-in-places.ts';

const day = 24 * 60 * 60_000;
const newSignIn = 'Security alert: a new sign-in to your ERP System account';
// Public test addresses, with the countries this test's lookup gives them.
const sweden = '198.51.100.10';
const germany = '198.51.100.20';
const countries: Record<string, string> = { [sweden]: 'SE', [germany]: 'DE' };

let t: IdentityApp;
let astrid: Person; // Owner
let clara: Person; // Manager
let companyId: string;
let claraMember: string;

beforeAll(async () => {
  t = await createIdentityApp({ countryOf: (ip) => countries[ip] });
});
afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await t.reset();
  companyId = await t.addCompany('nordvik-lund', 'Nordvik & Lund AB');
  astrid = await t.addPerson('Astrid Nordvik', 'astrid@nordvik-lund.example');
  clara = await t.addPerson('Clara Ek', 'clara@nordvik-lund.example');
  await t.addMember(companyId, astrid.id, 'owner');
  claraMember = await t.addMember(companyId, clara.id, 'manager');
});

const devicesOf = (person: Person) =>
  t.db
    .select()
    .from(knownDevices)
    .where(eq(knownDevices.userId, person.id))
    .orderBy(asc(knownDevices.createdAt));
const countriesOf = async (person: Person) =>
  (
    await t.db
      .select({ country: ownerCountries.country })
      .from(ownerCountries)
      .where(eq(ownerCountries.userId, person.id))
  )
    .map((row) => row.country)
    .sort();
const alerts = () => t.mailer.sent.filter((m) => m.subject === newSignIn);

describe('devices', () => {
  it("an Owner's first sign-in gives the browser a device cookie, stores only its hash, and doesn't alert", async () => {
    await t.signIn('nordvik-lund', astrid);
    const cookie = t.deviceOf(astrid);
    expect(cookie).toMatch(/^erp_device=[A-Za-z0-9_-]{43}$/);
    const rows = await devicesOf(astrid);
    expect(rows).toHaveLength(1);
    const token = cookie?.slice('erp_device='.length) ?? '';
    expect(rows[0]?.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(alerts()).toEqual([]);
    expect(await t.stored('alert_sent')).toEqual([]);
  });

  it('sets the cookie HttpOnly, SameSite=Strict, for 400 days, and __Host- and Secure in production', async () => {
    const res = await t.request('POST', '/api/c/nordvik-lund/session', {
      payload: { email: clara.email, password: testPassword, language: 'en' },
    });
    expect(res.statusCode).toBe(200);
    // Clara is a Manager: no device cookie at all.
    expect(JSON.stringify(res.headers['set-cookie'] ?? [])).not.toContain('erp_device');

    await t.db.update(users).set({ twoFactorEnabled: false }).where(eq(users.id, astrid.id));
    const owner = await t.request('POST', '/api/c/nordvik-lund/session', {
      payload: { email: astrid.email, password: testPassword, language: 'en' },
    });
    const header = [owner.headers['set-cookie'] ?? []]
      .flat()
      .find((line) => line.startsWith('erp_device='));
    expect(header).toMatch(
      new RegExp(
        `^erp_device=[A-Za-z0-9_-]{43}; Max-Age=${deviceDays * 24 * 60 * 60}; Path=/; HttpOnly; SameSite=Strict$`,
      ),
    );
    const production = loadConfig({
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://erp.example.com',
      TRUST_PROXY_HOPS: '1',
      STORAGE_DIR: '/home/app/erp-storage',
      SMTP_URL: 'smtps://smtp.example.com:465',
      MAIL_FROM: 'no-reply@erp.example.com',
      OPS_ALERT_EMAIL: 'ops@erp.example.com',
      CONTACT_EMAIL: 'privacy@erp.example.com',
      DB_NAME: 'erp',
      DB_USER: 'erp_app',
      DB_PASSWORD: 'x'.repeat(32),
      COOKIE_SECRET: 'y'.repeat(32),
      DATA_KEY: `${'B'.repeat(43)}=`,
      BACKUP_KEY: `${'C'.repeat(43)}=`,
      JOBS_TOKEN: 'j'.repeat(43),
    });
    expect(deviceCookieName(production)).toBe('__Host-erp_device');
  });

  it('never logs, stores or emails a device cookie (LOG-2)', async () => {
    await t.signIn('nordvik-lund', astrid, { ip: sweden });
    const first = t.deviceOf(astrid)?.slice('erp_device='.length) ?? '';
    await t.signIn('nordvik-lund', astrid, { ip: germany, newDevice: true });
    const second = t.deviceOf(astrid)?.slice('erp_device='.length) ?? '';
    expect(alerts()).toHaveLength(1);
    const stored = JSON.stringify(await t.db.select().from(securityEvents));
    for (const token of [first, second]) {
      expect(token).toHaveLength(43);
      expect(t.logText()).not.toContain(token);
      expect(stored).not.toContain(token);
      expect(JSON.stringify(t.mailer.sent)).not.toContain(token);
    }
  });

  it('the same browser signing in again is known: no alert, no new device', async () => {
    await t.signIn('nordvik-lund', astrid);
    const first = (await devicesOf(astrid))[0];
    t.clock.now += day;
    await t.signIn('nordvik-lund', astrid);
    const rows = await devicesOf(astrid);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.lastSeenAt.getTime()).toBeGreaterThan(first?.lastSeenAt.getTime() ?? 0);
    expect(alerts()).toEqual([]);
  });

  it('another browser alerts the Owner, in their language, with the device and the IP', async () => {
    await t.signIn('nordvik-lund', astrid);
    await t.signIn('nordvik-lund', astrid, { newDevice: true, ip: '10.9.8.7' });
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]?.to).toBe(astrid.email);
    expect(alerts()[0]?.text).toContain('10.9.8.7');
    expect(alerts()[0]?.text).toContain('https://erp.example.com/login/reset');
    expect(alerts()[0]?.text).toContain(
      'https://erp.example.com/c/nordvik-lund/settings/security-log',
    );
    expect(alerts()[0]?.text).not.toContain('DB-IP'); // a private address has no country
    expect(await devicesOf(astrid)).toHaveLength(2);
    const stored = await t.stored('alert_sent');
    expect(stored.map((row) => [row.companyId, row.details])).toEqual([
      [companyId, { alert: 'new-sign-in', email: 'a***@nordvik-lund.example' }],
    ]);
  });

  it("someone else's device cookie, or a made-up one, counts as a new device", async () => {
    const bo = await t.addPerson('Bo Lund', 'bo@nordvik-lund.example');
    await t.addMember(companyId, bo.id, 'owner');
    await t.signIn('nordvik-lund', bo);
    await t.signIn('nordvik-lund', astrid);
    const borrowed = t.deviceOf(bo) ?? '';
    for (const device of [borrowed, `erp_device=${'A'.repeat(43)}`, 'erp_device=short']) {
      t.mailer.sent.length = 0;
      await t.signIn('nordvik-lund', astrid, { device });
      expect(
        alerts().map((m) => m.to),
        device,
      ).toEqual([astrid.email]);
      // A cookie of its own replaces the one it came with.
      expect(t.deviceOf(astrid)).not.toBe(device);
    }
  });

  it(`keeps at most ${devicesPerOwner} devices per Owner, forgetting the oldest`, async () => {
    await t.signIn('nordvik-lund', astrid);
    const oldest = (await devicesOf(astrid))[0];
    for (let i = 0; i < devicesPerOwner + 2; i += 1) {
      t.clock.now += 1000;
      await t.signIn('nordvik-lund', astrid, { newDevice: true });
    }
    const rows = await devicesOf(astrid);
    expect(rows).toHaveLength(devicesPerOwner);
    expect(rows.map((row) => row.id)).not.toContain(oldest?.id);
  });

  it('Managers and Employees are never tracked', async () => {
    await t.signIn('nordvik-lund', clara, { ip: sweden });
    await t.signIn('nordvik-lund', clara, { ip: germany, newDevice: true });
    expect(t.deviceOf(clara)).toBeUndefined();
    expect(await devicesOf(clara)).toEqual([]);
    expect(await countriesOf(clara)).toEqual([]);
    expect(t.mailer.sent).toEqual([]);
  });
});

describe('countries', () => {
  it("the first country doesn't alert, the same one again doesn't, and a new one does", async () => {
    await t.signIn('nordvik-lund', astrid, { ip: sweden });
    await t.signIn('nordvik-lund', astrid, { ip: sweden });
    expect(alerts()).toEqual([]);
    expect(await countriesOf(astrid)).toEqual(['SE']);

    await t.signIn('nordvik-lund', astrid, { ip: germany });
    expect(alerts()).toHaveLength(1);
    const text = alerts()[0]?.text ?? '';
    expect(text).toContain('Germany');
    expect(text).toContain(germany);
    expect(text).toContain('IP Geolocation by DB-IP (https://db-ip.com)');
    expect(await countriesOf(astrid)).toEqual(['DE', 'SE']);
  });

  it('a new device and a new country together send one email', async () => {
    await t.signIn('nordvik-lund', astrid, { ip: sweden });
    await t.signIn('nordvik-lund', astrid, { ip: germany, newDevice: true });
    expect(alerts()).toHaveLength(1);
  });

  it('a private or unknown address has no country, so it never alerts', async () => {
    await t.signIn('nordvik-lund', astrid, { ip: sweden });
    await t.signIn('nordvik-lund', astrid, { ip: '10.0.0.1' });
    await t.signIn('nordvik-lund', astrid, { ip: '203.0.113.99' });
    expect(alerts()).toEqual([]);
    expect(await countriesOf(astrid)).toEqual(['SE']);
  });
});

describe('the other ways in', () => {
  it('a new Owner joining by invitation gets their first device, without an alert', async () => {
    const session = await t.signIn('nordvik-lund', astrid);
    await t.reauthenticate('nordvik-lund', session, astrid);
    const newcomer = 'sofia@nordvik-lund.example';
    await t.request('POST', '/api/c/nordvik-lund/invitations', {
      cookies: [session],
      payload: { email: newcomer, role: 'owner', language: 'en' },
    });
    const invitation = t.mailer.sent.find((m) => m.to === newcomer);
    const token = /\/invite#([A-Za-z0-9_-]+)/.exec(invitation?.text ?? '')?.[1] ?? '';
    t.mailer.sent.length = 0;
    const res = await t.request('POST', '/api/invitations/accept', {
      payload: { token, name: 'Sofia Ek', password: testPassword },
    });
    expect(res.statusCode).toBe(201);
    const set = JSON.stringify(res.headers['set-cookie'] ?? []);
    expect(set).toContain('erp_device=');
    const [sofia] = await t.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, newcomer));
    expect(await devicesOf({ id: sofia?.id ?? '', email: newcomer })).toHaveLength(1);
    expect(alerts()).toEqual([]);
  });
});

describe('clean-up', () => {
  it('devices and countries unused for 400 days go in the daily job; newer ones stay', async () => {
    await t.signIn('nordvik-lund', astrid, { ip: sweden });
    t.clock.now += 300 * day;
    await t.signIn('nordvik-lund', astrid, { ip: germany, newDevice: true });
    const removed = await identityRetention(t.db)['devices-and-countries'](
      new Date(t.clock.now + 101 * day),
    );
    expect(removed).toBe(2); // the old device and Sweden
    expect(await devicesOf(astrid)).toHaveLength(1);
    expect(await countriesOf(astrid)).toEqual(['DE']);
  });

  it('someone who stops being an Owner loses their devices and countries', async () => {
    const bo = await t.addPerson('Bo Lund', 'bo@nordvik-lund.example');
    const boMember = await t.addMember(companyId, bo.id, 'owner');
    await t.signIn('nordvik-lund', bo, { ip: sweden });
    expect(await devicesOf(bo)).toHaveLength(1);
    const session = await t.signIn('nordvik-lund', astrid);
    await t.reauthenticate('nordvik-lund', session, astrid);
    const res = await t.request('POST', `/api/c/nordvik-lund/members/${boMember}/role`, {
      cookies: [session],
      payload: { role: 'employee' },
    });
    expect(res.statusCode).toBe(200);
    expect(await devicesOf(bo)).toEqual([]);
    expect(await countriesOf(bo)).toEqual([]);
    // Clara's role changes don't touch anyone's devices.
    await t.request('POST', `/api/c/nordvik-lund/members/${claraMember}/role`, {
      cookies: [session],
      payload: { role: 'employee' },
    });
    expect(await devicesOf(astrid)).toHaveLength(1);
  });
});
