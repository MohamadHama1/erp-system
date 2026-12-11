// Security alerts to people (LOG-3, T24): every active Owner and the person concerned hear about a
// change to who is an Owner, and a person hears when 10 wrong codes lock their two-step sign-in.
// Each email is in its recipient's language and is stored as `alert_sent`.
import type { FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { knownDevices, twoFactors, users } from '../../db/schema/index.ts';
import {
  createIdentityApp,
  testPassword,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { totpCode } from '../../../../tests/setup/totp.ts';
import { createAlerts } from './alerts.ts';

const subjects = {
  ownerChange: {
    en: 'Security alert: a change to the Owners of your company',
    sv: 'Säkerhetsvarning: en ändring bland ägarna av ditt företag',
  },
  locked: {
    en: 'Security alert: two-step sign-in is locked on your account',
    de: 'Sicherheitshinweis: Die Anmeldung in zwei Schritten ist für Ihr Konto gesperrt',
  },
};
const minute = 60_000;

let t: IdentityApp;
let companyId: string;
let astrid: Person; // Owner
let bo: Person; // Owner, emails in Swedish
let clara: Person; // Manager
let dan: Person; // Employee
let ids: { bo: string; clara: string; dan: string };

beforeAll(async () => {
  t = await createIdentityApp();
});
afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await t.reset();
  companyId = await t.addCompany('nordvik-lund', 'Nordvik & Lund AB');
  astrid = await t.addPerson('Astrid Nordvik', 'astrid@nordvik-lund.example');
  bo = await t.addPerson('Bo Lund', 'bo@nordvik-lund.example');
  clara = await t.addPerson('Clara Ek', 'clara@nordvik-lund.example');
  dan = await t.addPerson('Dan Sjö', 'dan@nordvik-lund.example', { twoFactor: false });
  await t.addMember(companyId, astrid.id, 'owner');
  ids = {
    bo: await t.addMember(companyId, bo.id, 'owner'),
    clara: await t.addMember(companyId, clara.id, 'manager'),
    dan: await t.addMember(companyId, dan.id, 'employee'),
  };
  await t.db.update(users).set({ emailLanguage: 'sv' }).where(eq(users.id, bo.id));
});

/** Astrid, signed in, with a fresh code: what an Owner needs to change Owners (ADM-2). */
async function asAstrid(): Promise<string> {
  const session = await t.signIn('nordvik-lund', astrid);
  await t.reauthenticate('nordvik-lund', session, astrid);
  t.mailer.sent.length = 0;
  return session;
}

const alertsTo = () =>
  t.mailer.sent
    .filter((m) => Object.values(subjects.ownerChange).includes(m.subject))
    .map((m) => m.to)
    .sort();

describe('a change to who is an Owner', () => {
  it('an Owner invitation tells every active Owner, each in their language', async () => {
    const session = await asAstrid();
    const res = await t.request('POST', '/api/c/nordvik-lund/invitations', {
      cookies: [session],
      payload: { email: 'eva@nordvik-lund.example', role: 'owner', language: 'en' },
    });
    expect(res.statusCode).toBe(201);
    expect(alertsTo()).toEqual([astrid.email, bo.email]);
    const toBo = t.mailer.sent.find((m) => m.to === bo.email);
    expect(toBo?.subject).toBe(subjects.ownerChange.sv);
    expect(toBo?.text).toContain('eva@nordvik-lund.example');
    expect(toBo?.text).toContain('https://erp.example.com/c/nordvik-lund/settings/security-log');
    const toAstrid = t.mailer.sent.find((m) => m.to === astrid.email);
    expect(toAstrid?.subject).toBe(subjects.ownerChange.en);

    const stored = await t.stored('alert_sent');
    expect(stored).toHaveLength(2);
    const details = stored.map((row) => row.details);
    expect(details.sort((a, b) => String(a.email).localeCompare(String(b.email)))).toEqual([
      { alert: 'owner-change', email: 'a***@nordvik-lund.example' },
      { alert: 'owner-change', email: 'b***@nordvik-lund.example' },
    ]);
    expect(stored.every((row) => row.companyId === companyId && row.userId === astrid.id)).toBe(
      true,
    );
  });

  it('resending an Owner invitation tells the Owners again: a new link went out', async () => {
    const session = await asAstrid();
    const invited = await t.request('POST', '/api/c/nordvik-lund/invitations', {
      cookies: [session],
      payload: { email: 'eva@nordvik-lund.example', role: 'owner', language: 'en' },
    });
    t.mailer.sent.length = 0;
    const { id } = invited.json<{ id: string }>();
    const res = await t.request('POST', `/api/c/nordvik-lund/invitations/${id}/resend`, {
      cookies: [session],
    });
    expect(res.statusCode).toBe(200);
    expect(alertsTo()).toEqual([astrid.email, bo.email]);
  });

  it('inviting a Manager or an Employee sends no alert', async () => {
    const session = await asAstrid();
    for (const [email, role] of [
      ['eva@nordvik-lund.example', 'manager'],
      ['finn@nordvik-lund.example', 'employee'],
    ]) {
      const res = await t.request('POST', '/api/c/nordvik-lund/invitations', {
        cookies: [session],
        payload: { email, role, language: 'en' },
      });
      expect(res.statusCode).toBe(201);
    }
    expect(alertsTo()).toEqual([]);
    expect(await t.stored('alert_sent')).toEqual([]);
  });

  it('making someone an Owner tells every Owner, them included, once each', async () => {
    const session = await asAstrid();
    const res = await t.request('POST', `/api/c/nordvik-lund/members/${ids.clara}/role`, {
      cookies: [session],
      payload: { role: 'owner' },
    });
    expect(res.statusCode).toBe(200);
    expect(alertsTo()).toEqual([astrid.email, bo.email, clara.email]);
    expect(t.mailer.sent.find((m) => m.to === clara.email)?.text).toContain('Clara Ek');
  });

  it('taking the Owner role away tells the Owners and the person, and forgets their devices', async () => {
    await t.signIn('nordvik-lund', bo); // Bo's browser becomes a known device
    const session = await asAstrid();
    const res = await t.request('POST', `/api/c/nordvik-lund/members/${ids.bo}/role`, {
      cookies: [session],
      payload: { role: 'manager' },
    });
    expect(res.statusCode).toBe(200);
    expect(alertsTo()).toEqual([astrid.email, bo.email]);
    // Bo's emails now follow the language he last signed in with: English, from the helper.
    expect(t.mailer.sent.find((m) => m.to === bo.email)?.subject).toBe(subjects.ownerChange.en);
    expect(await t.db.select().from(knownDevices).where(eq(knownDevices.userId, bo.id))).toEqual(
      [],
    );
  });

  it("switching an Owner's account off or on tells the Owners and that Owner", async () => {
    const session = await asAstrid();
    for (const status of ['disabled', 'active']) {
      const res = await t.request('POST', `/api/c/nordvik-lund/members/${ids.bo}/status`, {
        cookies: [session],
        payload: { status },
      });
      expect(res.statusCode).toBe(200);
      // Bo hears either way. While switched off, he isn't an active Owner, but he is the person.
      expect(alertsTo()).toEqual([astrid.email, bo.email]);
      t.mailer.sent.length = 0;
    }
  });

  it('other role and status changes send no alert, and nor does a change that changes nothing', async () => {
    const session = await asAstrid();
    const changes: [string, object][] = [
      [`${ids.clara}/role`, { role: 'employee' }],
      [`${ids.dan}/role`, { role: 'manager' }],
      [`${ids.dan}/status`, { status: 'disabled' }],
      [`${ids.bo}/role`, { role: 'owner' }],
      [`${ids.bo}/status`, { status: 'active' }],
    ];
    for (const [path, payload] of changes) {
      const res = await t.request('POST', `/api/c/nordvik-lund/members/${path}`, {
        cookies: [session],
        payload,
      });
      expect(res.statusCode, path).toBe(200);
    }
    expect(t.mailer.sent).toEqual([]);
    expect(await t.stored('alert_sent')).toEqual([]);
  });

  it("a disabled Owner doesn't hear about other people's changes", async () => {
    const session = await asAstrid();
    await t.request('POST', `/api/c/nordvik-lund/members/${ids.bo}/status`, {
      cookies: [session],
      payload: { status: 'disabled' },
    });
    t.mailer.sent.length = 0;
    await t.request('POST', `/api/c/nordvik-lund/members/${ids.clara}/role`, {
      cookies: [session],
      payload: { role: 'owner' },
    });
    expect(alertsTo()).toEqual([astrid.email, clara.email]);
  });
});

describe('two-step sign-in locked', () => {
  /** A wrong code: the code for 10 minutes from now. */
  const wrongFor = (person: Person) => totpCode(person.secret ?? '', Date.now() + 10 * minute);
  const lockedAlerts = () =>
    t.mailer.sent.filter((m) => Object.values(subjects.locked).includes(m.subject));

  /** Signs in with the right password, in German, then sends a wrong code: `count` times. */
  async function wrongCodesAtSignIn(person: Person, count: number): Promise<number[]> {
    const statuses: number[] = [];
    for (let i = 0; i < count; i += 1) {
      // Each sign-in step takes up to 5 codes; a new one starts after that.
      const first = await t.request('POST', '/api/c/nordvik-lund/session', {
        payload: { email: person.email, password: testPassword, language: 'de' },
      });
      const step = [first.headers['set-cookie'] ?? []].flat().find((c) => c.startsWith('erp_2fa='));
      const res = await t.request('POST', '/api/c/nordvik-lund/session/2fa', {
        cookies: [step?.split(';')[0] ?? ''],
        payload: { method: 'totp', code: wrongFor(person) },
      });
      statuses.push(res.statusCode);
    }
    return statuses;
  }

  it('the 10th wrong code at sign-in emails the person once, in the language they sign in with', async () => {
    const statuses = await wrongCodesAtSignIn(astrid, 9);
    expect(statuses.every((status) => status === 401)).toBe(true);
    expect(lockedAlerts()).toEqual([]);

    expect(await wrongCodesAtSignIn(astrid, 1)).toEqual([401]);
    expect(lockedAlerts().map((m) => [m.to, m.subject])).toEqual([
      [astrid.email, subjects.locked.de],
    ]);
    expect(lockedAlerts()[0]?.text).toContain('https://erp.example.com/login/reset');
    expect(lockedAlerts()[0]?.text).toContain('15');

    // Tries while locked don't send it again.
    expect(await wrongCodesAtSignIn(astrid, 3)).toEqual([429, 429, 429]);
    expect(lockedAlerts()).toHaveLength(1);
    const stored = await t.stored('alert_sent');
    expect(stored.map((row) => [row.companyId, row.userId, row.details])).toEqual([
      [companyId, null, { alert: 'two-factor-locked', email: 'a***@nordvik-lund.example' }],
    ]);
  });

  it("wrong codes when confirming an action don't lock 2FA or alert: their own limit holds them", async () => {
    const session = await t.signIn('nordvik-lund', bo);
    t.mailer.sent.length = 0;
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      const res = await t.request('POST', '/api/c/nordvik-lund/reauth', {
        cookies: [session],
        payload: { method: 'totp', code: wrongFor(bo) },
      });
      statuses.push(res.statusCode);
    }
    expect(statuses).toEqual([...Array<number>(10).fill(422), 429, 429]);
    expect(lockedAlerts()).toEqual([]);
    const [row] = await t.db
      .select({ lockedUntil: twoFactors.lockedUntil })
      .from(twoFactors)
      .where(eq(twoFactors.userId, bo.id));
    expect(row?.lockedUntil).toBeNull();
  });

  it('a lock that has passed alerts again the next time', async () => {
    await wrongCodesAtSignIn(astrid, 10);
    await t.db
      .update(twoFactors)
      .set({ lockedUntil: new Date(Date.now() - 1000) })
      .where(eq(twoFactors.userId, astrid.id));
    await wrongCodesAtSignIn(astrid, 10);
    expect(lockedAlerts()).toHaveLength(2);
  });
});

describe('an alert that fails', () => {
  it("is logged, and doesn't fail the action that caused it", async () => {
    const broken = {
      select: () => {
        throw new Error('database gone');
      },
    } as unknown as IdentityApp['db'];
    const alerts = createAlerts({
      config: t.config,
      db: broken,
      delivererFor: () => () => undefined,
    });
    const error = vi.fn();
    const request = { log: { error } } as unknown as FastifyRequest;
    await expect(
      alerts.twoFactorLocked(request, {
        userId: 'u',
        companyId: 'c',
        companyName: 'C',
        minutes: 15,
      }),
    ).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(expect.anything(), 'security alert not sent');
  });
});
