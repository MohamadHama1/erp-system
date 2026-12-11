// Company sign-up against the real test database (SPEC-identity §6, T18): AUTH-2, AUTH-3, AUTH-5,
// AUTH-7, RATE-1 and LOG-2, plus the bot checks and the single-use link.
import { Writable } from 'node:stream';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { csrfHeaders } from '../../../../tests/setup/csrf.ts';
import { testAppLogin, testMigrateLogin, truncateAllTables } from '../../../../tests/setup/db.ts';
import { buildApp } from '../../app.ts';
import { loadConfig } from '../../config/env.ts';
import { createDatabase, type DatabaseHandle } from '../../db/client.ts';
import {
  accounts,
  companies,
  memberships,
  sessions,
  signupRequests,
  users,
} from '../../db/schema/index.ts';
import { loggerOptions } from '../../logger.ts';
import { memoryMailer } from '../../mail/mailer.ts';
import { hashLinkToken } from './tokens.ts';

const config = loadConfig({ NODE_ENV: 'test', APP_ORIGIN: 'https://erp.example.com' });
const mailer = memoryMailer();
const logLines: string[] = [];
let handle: DatabaseHandle;
let app: FastifyInstance;
// Reset to the real time before each test: Better Auth checks a session's expiry against it.
let clock = Date.now();
let nextIp = 1;

const strongPassword = 'violet-harbour-lantern-92';

beforeAll(async () => {
  handle = createDatabase(testAppLogin());
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines.push(chunk.toString('utf8'));
      callback();
    },
  });
  app = await buildApp(config, {
    logger: { ...loggerOptions('info'), stream },
    identity: { db: handle.db, mailer, now: () => new Date(clock) },
    // As in production: every security event is stored too (T24).
    securityLog: { db: handle.db, now: () => new Date(clock) },
  });
  await app.ready();
});

beforeEach(async () => {
  clock = Date.now();
  await truncateAllTables(testMigrateLogin());
  mailer.sent.length = 0;
  logLines.length = 0;
});

afterAll(async () => {
  await app.close();
  await truncateAllTables(testMigrateLogin());
  await handle.close();
});

/** Each test signs up from its own address, so the per-IP limits don't run into each other. */
function freshIp(): string {
  nextIp += 1;
  return `10.18.${Math.floor(nextIp / 250)}.${nextIp % 250}`;
}

interface SignupFields {
  companyName: string;
  workspace: string;
  country: 'SE' | 'DE';
  name: string;
  email: string;
  password: string;
  language: 'en' | 'sv' | 'de' | 'ar';
  website: string;
}

const defaults: SignupFields = {
  companyName: 'Nordvik Lund AB',
  workspace: 'nordvik-lund',
  country: 'SE',
  name: 'Anna Berg',
  email: 'anna.berg@example.com',
  password: strongPassword,
  language: 'sv',
  website: '',
};

/** What a person does: open the form, take a few seconds, send it. */
async function signUp(
  overrides: Partial<SignupFields> = {},
  { ip = freshIp(), fillMs = 5_000 }: { ip?: string; fillMs?: number } = {},
): Promise<LightMyRequestResponse> {
  const form = await app.inject({ method: 'GET', url: '/api/signup/form', remoteAddress: ip });
  const { formToken } = form.json<{ formToken: string }>();
  clock += fillMs;
  return app.inject({
    method: 'POST',
    url: '/api/signup',
    remoteAddress: ip,
    headers: await csrfHeaders(app, config.appOrigin),
    payload: { ...defaults, ...overrides, formToken },
  });
}

async function verify(
  token: string,
  ip = freshIp(),
  cookie?: string,
): Promise<LightMyRequestResponse> {
  const headers = await csrfHeaders(app, config.appOrigin, ip);
  return app.inject({
    method: 'POST',
    url: '/api/signup/verify',
    remoteAddress: ip,
    headers:
      cookie === undefined ? headers : { ...headers, cookie: `${headers.cookie}; ${cookie}` },
    payload: { token },
  });
}

/** The `name=value` part of the session cookie a response set, if any. */
function sessionCookieFrom(res: LightMyRequestResponse): string | undefined {
  const all = [res.headers['set-cookie'] ?? []].flat();
  return all.find((line) => line.startsWith('erp_session='))?.split(';')[0];
}

/** The token from the newest verification email: it's after the # in the link. */
function tokenFromLastEmail(): string {
  const text = mailer.sent.at(-1)?.text ?? '';
  const match = /\/signup\/verify#([A-Za-z0-9_-]{43})/.exec(text);
  if (!match?.[1]) throw new Error('no verification link in the last email');
  return match[1];
}

/** Signs up and follows the link, as a whole company. */
async function createCompany(overrides: Partial<SignupFields> = {}): Promise<void> {
  expect((await signUp(overrides)).statusCode).toBe(202);
  expect((await verify(tokenFromLastEmail())).statusCode).toBe(201);
}

const count = async (table: typeof users | typeof signupRequests | typeof companies) =>
  (await handle.db.select().from(table)).length;

describe('POST /api/signup', () => {
  it('stores a request with the token and password hashed, and emails the link', async () => {
    const res = await signUp({ email: 'Anna.Berg@Example.COM' });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ status: 'check-email' });

    const [request] = await handle.db.select().from(signupRequests);
    expect(request).toMatchObject({
      email: 'anna.berg@example.com',
      slug: 'nordvik-lund',
      country: 'SE',
      language: 'sv',
    });
    expect(request?.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/); // AUTH-2
    expect(request?.expiresAt.getTime()).toBe(clock + 24 * 60 * 60 * 1000); // AUTH-7
    expect(await count(companies)).toBe(0); // nothing exists until the link is followed

    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.to).toBe('anna.berg@example.com');
    expect(mailer.sent[0]?.subject).toContain('Bekräfta'); // in the form's language
    const token = tokenFromLastEmail();
    expect(request?.tokenHash).toBe(hashLinkToken(token));
    expect(JSON.stringify(request)).not.toContain(token);
  });

  it('answers the same for an email that already has an account, and stores nothing (AUTH-5)', async () => {
    const fresh = await signUp({ workspace: 'first-company' });
    await verify(tokenFromLastEmail());
    mailer.sent.length = 0;

    const known = await signUp({ workspace: 'second-company' });
    const unknown = await signUp({ workspace: 'third-company', email: 'new.person@example.com' });

    for (const res of [fresh, known, unknown]) {
      expect(res.statusCode).toBe(202);
      expect(res.body).toBe('{"status":"check-email"}');
    }
    expect(known.headers['content-type']).toBe(unknown.headers['content-type']);
    // The known email got a warning instead of a link, and no second request was stored for it.
    expect(mailer.sent.map((m) => m.to)).toEqual([
      'anna.berg@example.com',
      'new.person@example.com',
    ]);
    expect(mailer.sent[0]?.text).not.toContain('/signup/verify');
    expect(mailer.sent[0]?.text).toContain('https://erp.example.com/login');
    const requests = await handle.db.select().from(signupRequests);
    expect(requests.map((r) => r.email)).toEqual(['new.person@example.com']);
  });

  it.each([
    ['taken', { workspace: 'nordvik-lund' }, 'body.workspace', 'taken'],
    ['a look-alike', { workspace: 'n0rdvik-lund' }, 'body.workspace', 'look-alike'],
    ['badly formed', { workspace: 'Nordvik Lund!' }, 'body.workspace', 'format'],
    ['reserved', { workspace: 'adm1n' }, 'body.workspace', 'reserved'],
    ['too short', { password: 'short-pass1' }, 'body.password', 'too-short'],
    ['on the breached list', { password: 'password1234' }, 'body.password', 'breached'],
    [
      'a breached password with a suffix',
      { password: 'Password1234!' },
      'body.password',
      'breached',
    ],
    // Joined at runtime, so the secret scanner (GIT-1) doesn't read a fictional password as a key.
    [
      'built from the email',
      { password: ['anna.berg', 'summer-77'].join('-') },
      'body.password',
      'personal',
    ],
  ])(
    'refuses a workspace or password that is %s, and stores nothing',
    async (_, overrides, field, code) => {
      await createCompany({ email: 'first.owner@example.com' });
      mailer.sent.length = 0;
      const requestsBefore = await count(signupRequests);

      const res = await signUp({ email: 'second.owner@example.com', ...overrides });
      expect(res.statusCode).toBe(422);
      expect(res.json<{ error: { fields: Record<string, string> } }>().error.fields[field]).toBe(
        code,
      );
      expect(await count(signupRequests)).toBe(requestsBefore);
      expect(mailer.sent).toHaveLength(0);
    },
  );

  it.each([
    ['a missing field', { name: undefined }],
    ['an unknown field', { isAdmin: true }],
    ['a name with a line break', { name: 'Anna\nBerg' }],
    ['an email without a domain', { email: 'anna@' }],
    ['an unknown country', { country: 'NO' }],
  ])('refuses %s with 422', async (_, overrides) => {
    const res = await signUp(overrides as Partial<SignupFields>);
    expect(res.statusCode).toBe(422);
    expect(await count(signupRequests)).toBe(0);
  });

  describe('bot checks', () => {
    it.each([
      ['the hidden field is filled in', { website: 'https://spam.example' }, 5_000],
      ['the form is sent within seconds', {}, 1_000],
    ])('when %s, answers as usual but stores and sends nothing', async (_, overrides, fillMs) => {
      const res = await signUp(overrides, { fillMs });
      expect(res.statusCode).toBe(202);
      expect(res.json()).toEqual({ status: 'check-email' });
      expect(await count(signupRequests)).toBe(0);
      expect(mailer.sent).toHaveLength(0);
      expect(logLines.join('')).toContain('signup_blocked');
    });

    it('treats a forged form timer the same way', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/signup',
        remoteAddress: freshIp(),
        headers: await csrfHeaders(app, config.appOrigin),
        payload: { ...defaults, formToken: `${clock - 60_000}.forged` },
      });
      expect(res.statusCode).toBe(202);
      expect(await count(signupRequests)).toBe(0);
    });

    it('asks for a reload when the form was opened more than 2 hours ago', async () => {
      const res = await signUp({}, { fillMs: 3 * 60 * 60 * 1000 });
      expect(res.statusCode).toBe(422);
      expect(res.json<{ error: { fields: Record<string, string> } }>().error.fields).toEqual({
        'body.formToken': 'expired',
      });
    });
  });

  it('allows 5 sign-ups an hour from one IP, then answers 429 with Retry-After (RATE-1)', async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i += 1) {
      const res = await signUp(
        { workspace: `company-${i}a`, email: `person${i}@example.com` },
        { ip },
      );
      expect(res.statusCode).toBe(202);
    }
    const sixth = await signUp({ workspace: 'company-6a', email: 'person6@example.com' }, { ip });
    expect(sixth.statusCode).toBe(429);
    expect(sixth.headers['retry-after']).toBeDefined();
  });

  it('never writes the password, the token or the full email to the log (LOG-2)', async () => {
    await signUp();
    const token = tokenFromLastEmail();
    await verify(token);
    const log = logLines.join('');
    expect(log).toContain('signup_requested');
    expect(log).toContain('a***@example.com');
    expect(log).not.toContain(strongPassword);
    expect(log).not.toContain(token);
    expect(log).not.toContain('anna.berg@example.com');
  });

  it('needs the CSRF token and the right Origin, like every write request (SES-3)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/signup',
      remoteAddress: freshIp(),
      headers: { origin: 'https://evil.example' },
      payload: { ...defaults, formToken: 'x' },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('POST /api/signup/verify', () => {
  it('creates the company, the Owner with an Argon2id password, and the membership', async () => {
    await signUp();
    const res = await verify(tokenFromLastEmail());
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ workspace: 'nordvik-lund', companyName: 'Nordvik Lund AB' });

    const [company] = await handle.db.select().from(companies);
    expect(company).toMatchObject({
      slug: 'nordvik-lund',
      slugSkeleton: 'nordvlklund',
      name: 'Nordvik Lund AB',
      country: 'SE',
    });
    expect(company?.id).toMatch(/^[0-9a-f-]{36}$/); // random, not a counter (TEN-1)
    const [user] = await handle.db.select().from(users);
    expect(user).toMatchObject({
      name: 'Anna Berg',
      email: 'anna.berg@example.com',
      emailVerified: true,
    });
    const [account] = await handle.db.select().from(accounts);
    expect(account).toMatchObject({
      providerId: 'credential',
      userId: user?.id,
      accountId: user?.id,
    });
    expect(account?.password).toMatch(/^\$argon2id\$/);
    const [membership] = await handle.db.select().from(memberships);
    expect(membership).toMatchObject({
      companyId: company?.id,
      userId: user?.id,
      role: 'owner',
      status: 'active',
    });
    expect(await count(signupRequests)).toBe(0);
    // LOG-1: the new Owner and company are in the event, the email masked.
    const completed = logLines.find((l) => l.includes('"securityEvent":"signup_completed"')) ?? '';
    expect(completed).toContain(`"userId":"${user?.id ?? ''}"`);
    expect(completed).toContain(`"companyId":"${company?.id ?? ''}"`);
    expect(completed).not.toContain('anna.berg@');
  });

  it('works once: the same link again is refused (AUTH-7)', async () => {
    await signUp();
    const token = tokenFromLastEmail();
    expect((await verify(token)).statusCode).toBe(201);
    const again = await verify(token);
    expect(again.statusCode).toBe(410);
    expect(again.json<{ error: { code: string } }>().error.code).toBe('LINK_INVALID');
    expect(await count(companies)).toBe(1);
  });

  it('refuses a link after 24 hours (AUTH-7)', async () => {
    await signUp();
    const token = tokenFromLastEmail();
    clock += 24 * 60 * 60 * 1000 + 1;
    expect((await verify(token)).statusCode).toBe(410);
    expect(await count(companies)).toBe(0);
  });

  it('refuses an older link once a newer one was sent to the same email', async () => {
    await signUp({ workspace: 'first-try' });
    const older = tokenFromLastEmail();
    await signUp({ workspace: 'second-try' });
    const newer = tokenFromLastEmail();
    expect((await verify(older)).statusCode).toBe(410);
    expect((await verify(newer)).statusCode).toBe(201);
  });

  it('refuses an unknown token the same way, and logs it (LOG-1)', async () => {
    expect((await verify('A'.repeat(43))).statusCode).toBe(410);
    const invalid = logLines.filter((l) => l.includes('"securityEvent":"signup_link_invalid"'));
    expect(invalid).toHaveLength(1);
    expect(invalid[0]).not.toContain('A'.repeat(43)); // never the token (LOG-2)
  });

  it('gives the workspace to whoever verifies first', async () => {
    await signUp({ email: 'first@example.com' });
    const first = tokenFromLastEmail();
    await signUp({ email: 'second@example.com' });
    const second = tokenFromLastEmail();
    expect((await verify(second)).statusCode).toBe(201);
    const late = await verify(first);
    expect(late.statusCode).toBe(409);
    expect(late.json<{ error: { code: string } }>().error.code).toBe('WORKSPACE_TAKEN');
    expect(await count(companies)).toBe(1);
  });

  it('refuses a link for an email that got an account in the meantime', async () => {
    await signUp({ workspace: 'first-one' });
    const first = tokenFromLastEmail();
    await verify(first);
    // A second request with the same email can't exist (it got the warning email instead), so
    // simulate one that was stored before the account was created.
    await handle.db.insert(signupRequests).values({
      id: '00000000-0000-4000-8000-000000000001',
      email: 'anna.berg@example.com',
      tokenHash: hashLinkToken('B'.repeat(43)),
      companyName: 'Late AB',
      slug: 'late-one',
      country: 'DE',
      ownerName: 'Anna Berg',
      passwordHash: 'x',
      language: 'en',
      expiresAt: new Date(clock + 60_000),
      createdAt: new Date(clock),
    });
    expect((await verify('B'.repeat(43))).statusCode).toBe(410);
    expect(await count(users)).toBe(1);
    const left = await handle.db
      .select()
      .from(signupRequests)
      .where(eq(signupRequests.slug, 'late-one'));
    expect(left).toHaveLength(0); // used up even though it was refused
  });
});

describe('the new Owner is signed in by the link (§6, T19)', () => {
  it('sets the session cookie, and the session is the Owner in the new workspace', async () => {
    await signUp();
    const res = await verify(tokenFromLastEmail());
    expect(res.statusCode).toBe(201);
    const setCookie = [res.headers['set-cookie'] ?? []]
      .flat()
      .find((line) => line.startsWith('erp_session='));
    expect(setCookie).toMatch(
      /^erp_session=[^;]+; Max-Age=43200; Path=\/; HttpOnly; SameSite=Strict$/,
    );

    const me = await app.inject({
      method: 'GET',
      url: '/api/c/nordvik-lund/session',
      remoteAddress: freshIp(),
      headers: { cookie: sessionCookieFrom(res) ?? '' },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      user: { name: 'Anna Berg', email: 'anna.berg@example.com' },
      role: 'owner',
      workspace: { slug: 'nordvik-lund', name: 'Nordvik Lund AB', country: 'SE' },
    });
    const [session] = await handle.db.select().from(sessions);
    const [company] = await handle.db.select().from(companies);
    expect(session?.companyId).toBe(company?.id);
    expect(logLines.join('')).toContain('"method":"signup-link"');
  });

  it('ends the session the browser already had (one workspace per browser)', async () => {
    await signUp({ email: 'first@example.com', workspace: 'first-company' });
    const first = await verify(tokenFromLastEmail());
    const earlier = sessionCookieFrom(first);
    await signUp({ email: 'second@example.com', workspace: 'second-company' });
    const second = await verify(tokenFromLastEmail(), freshIp(), earlier);
    expect(second.statusCode).toBe(201);
    expect(await handle.db.select().from(sessions)).toHaveLength(1);

    const stale = await app.inject({
      method: 'GET',
      url: '/api/c/first-company/session',
      remoteAddress: freshIp(),
      headers: { cookie: earlier ?? '' },
    });
    expect(stale.statusCode).toBe(401);
  });

  it('starts no session for a refused link', async () => {
    await signUp();
    const token = tokenFromLastEmail();
    await verify(token);
    await handle.db.delete(sessions);
    const again = await verify(token);
    expect(again.statusCode).toBe(410);
    expect(sessionCookieFrom(again)).toBeUndefined();
    expect(await handle.db.select().from(sessions)).toHaveLength(0);
  });

  it("can't be reached over HTTP: Better Auth's handler is never mounted", async () => {
    for (const url of ['/api/auth/erp/verified-session', '/erp/verified-session']) {
      const res = await app.inject({
        method: 'POST',
        url,
        remoteAddress: freshIp(),
        headers: await csrfHeaders(app, config.appOrigin, freshIp()),
        payload: { userId: '00000000-0000-4000-8000-000000000001' },
      });
      expect(res.statusCode).toBe(404);
    }
  });
});

describe('GET /api/workspaces/available', () => {
  const status = async (address: string) =>
    (
      await app.inject({
        method: 'GET',
        url: `/api/workspaces/available?address=${encodeURIComponent(address)}`,
        remoteAddress: freshIp(),
      })
    ).json<{ status: string }>().status;

  it('says free, taken, look-alike, format or reserved', async () => {
    await createCompany();
    expect(await status('bauer-und-sohn')).toBe('free');
    expect(await status('nordvik-lund')).toBe('taken');
    expect(await status('Nordvik-Lund')).toBe('taken'); // typed in capitals
    expect(await status('n0rdvik-1und')).toBe('look-alike');
    expect(await status('no')).toBe('format');
    expect(await status('support')).toBe('reserved');
  });

  it('refuses unknown query fields', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/workspaces/available?address=abc&extra=1',
      remoteAddress: freshIp(),
    });
    expect(res.statusCode).toBe(422);
  });
});
