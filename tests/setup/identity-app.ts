// Test helper: the app with identity on the test database, and what a test needs to act as people
// in it: companies, people with or without 2FA, memberships, requests as a browser makes them,
// signing in with the code, re-authenticating, and the security events logged and stored (T24).
// Each test file makes one, and calls `reset()` before each test.
// Each person signs in from their own browser, which keeps the device cookie an Owner gets (T24),
// so only a test that asks for a new device or country gets the new-sign-in alert.
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { expect } from 'vitest';
import { buildApp } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config/env.ts';
import { createDatabase, type Database } from '../../src/server/db/client.ts';
import {
  accounts,
  companies,
  memberships,
  sessions,
  securityEvents,
  users,
  type Role,
} from '../../src/server/db/schema/index.ts';
import { loggerOptions } from '../../src/server/logger.ts';
import { memoryMailer } from '../../src/server/mail/mailer.ts';
import { hashPassword } from '../../src/server/modules/identity/passwords.ts';
import type { CountryLookup } from '../../src/server/security/geo.ts';
import { databaseStore } from '../../src/server/security/rate-limit.ts';
import { csrfHeaders } from './csrf.ts';
import { testAppLogin, testMigrateLogin, truncateAllTables } from './db.ts';
import { totpCode } from './totp.ts';
import { giveTwoFactor } from './two-factor.ts';

/** Everyone's password in these tests: random for each run, so no password sits in the code. */
export const testPassword = randomBytes(18).toString('base64url');

type Method = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE';
interface RequestOptions {
  /** `name=value` cookies, such as a session. */
  cookies?: string[];
  payload?: object;
  /** A raw body, such as an image, sent with `contentType`. */
  body?: Buffer;
  contentType?: string;
  /** More headers, such as If-None-Match. */
  headers?: Record<string, string>;
  /** The client's address. Each request gets a fresh private one if not given. */
  ip?: string;
}

interface SignInOptions {
  /** The client's address. A fresh private one, which has no country, if not given. */
  ip?: string;
  /** Sign in from another browser: without the device cookie this person's browser holds. */
  newDevice?: boolean;
  /** Sign in from a browser holding this device cookie (`erp_device=...`) instead. */
  device?: string;
}

export interface Person {
  id: string;
  email: string;
  /** The authenticator app's key, for someone with 2FA on. */
  secret?: string;
}

export interface IdentityApp {
  app: FastifyInstance;
  db: Database;
  config: ReturnType<typeof loadConfig>;
  mailer: ReturnType<typeof memoryMailer>;
  /** The time the app sees. Tests may move it. */
  clock: { now: number };
  /** Moves the clock, and every session with it, so nobody is signed out for being idle. */
  clockTo(at: number): Promise<void>;
  /** Empties every table, the logs and the sent emails. */
  reset(): Promise<void>;
  close(): Promise<void>;
  addCompany(slug: string, name: string, country?: 'SE' | 'DE'): Promise<string>;
  addPerson(name: string, email: string, options?: { twoFactor?: boolean }): Promise<Person>;
  addMember(companyId: string, userId: string, role: Role): Promise<string>;
  /** A request as a browser makes it: a write carries the CSRF token and Origin (SES-3). */
  request(method: Method, url: string, options?: RequestOptions): Promise<LightMyRequestResponse>;
  /** Signs in with the password, then the code for someone with 2FA: the session cookie. */
  signIn(workspace: string, person: Person, options?: SignInOptions): Promise<string>;
  /** The device cookie this person's browser holds (`erp_device=...`), if they've been given one. */
  deviceOf(person: Person): string | undefined;
  /** Confirms a code again on this session, for the actions that need it (ADM-2). */
  reauthenticate(workspace: string, session: string, person: Person): Promise<void>;
  /** The security events of this name logged since the last reset, as JSON lines. */
  events(name: string): string[];
  /** Everything the app logged since the last reset, for LOG-2's scans. */
  logText(): string;
  /** The security events of this name stored in the security log since the last reset, oldest first. */
  stored(name: string): Promise<StoredEvent[]>;
  /**
   * The ones stored while `act` runs. Events of the same moment come in no order of their own, so
   * the last one stored needn't be the newest: this tells them apart by their IDs.
   */
  storedDuring(name: string, act: () => Promise<unknown>): Promise<StoredEvent[]>;
}

type StoredEvent = typeof securityEvents.$inferSelect;

function cookieFrom(res: LightMyRequestResponse, name: string): string | undefined {
  const header = [res.headers['set-cookie'] ?? []].flat().find((c) => c.startsWith(`${name}=`));
  return header?.split(';')[0];
}

export interface IdentityAppOptions {
  /** The country of an IP address. DB-IP's committed data if not given. */
  countryOf?: CountryLookup;
  /** Where files are kept. A temporary folder if not given, which goes when the app closes. */
  storageDir?: string;
  /**
   * Count limits in the database, as production does, rather than in memory per route: for a
   * limit two routes share by its scope, such as the invitation link's (SPEC-privacy §13).
   */
  databaseLimits?: boolean;
  /**
   * The daily job's secrets, and the operator's mailbox its alerts go to (SPEC-privacy §9–§11).
   * Without them the job's route exists but answers 404 to everyone.
   */
  jobs?: { backupKey?: string; jobsToken?: string; opsAlertEmail?: string };
}

export async function createIdentityApp(options: IdentityAppOptions = {}): Promise<IdentityApp> {
  const storageDir = options.storageDir ?? (await mkdtemp(join(tmpdir(), 'erp-test-')));
  const config = loadConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: 'https://erp.example.com',
    STORAGE_DIR: storageDir,
    BACKUP_KEY: options.jobs?.backupKey,
    JOBS_TOKEN: options.jobs?.jobsToken,
    OPS_ALERT_EMAIL: options.jobs?.opsAlertEmail,
  });
  const handle = createDatabase(testAppLogin());
  const mailer = memoryMailer();
  const clock = { now: Date.now() };
  const logLines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const app = await buildApp(config, {
    logger: { ...loggerOptions('info'), stream },
    identity: {
      db: handle.db,
      mailer,
      now: () => new Date(clock.now),
      ...(options.countryOf === undefined ? {} : { countryOf: options.countryOf }),
    },
    securityLog: { db: handle.db, now: () => new Date(clock.now) },
    ...(options.databaseLimits === true
      ? { rateLimitStore: databaseStore(handle.db, () => new Date(clock.now)) }
      : {}),
    jobs: { exactConnection: handle.exactConnection },
  });
  await app.ready();
  const passwordHash = await hashPassword(testPassword);
  let nextIp = 1;
  const devices = new Map<string, string>();

  // Each request comes from its own address, so the per-IP limits never get in the way.
  const freshIp = () => {
    nextIp += 1;
    return `10.40.${Math.floor(nextIp / 250)}.${nextIp % 250}`;
  };

  const request: IdentityApp['request'] = async (
    method,
    url,
    { cookies = [], payload, body, contentType, headers: extra = {}, ip = freshIp() } = {},
  ) => {
    const headers: Record<string, string> =
      method === 'GET' || method === 'HEAD' ? {} : await csrfHeaders(app, config.appOrigin, ip);
    const cookie = [headers.cookie, ...cookies].filter(Boolean).join('; ');
    if (cookie !== '') headers.cookie = cookie;
    if (contentType !== undefined) headers['content-type'] = contentType;
    Object.assign(headers, extra);
    return app.inject({
      method,
      url,
      remoteAddress: ip,
      headers,
      ...(payload === undefined ? {} : { payload }),
      ...(body === undefined ? {} : { body }),
    });
  };

  const stored = (name: string): Promise<StoredEvent[]> =>
    handle.db
      .select()
      .from(securityEvents)
      .where(eq(securityEvents.event, name))
      .orderBy(asc(securityEvents.createdAt), asc(securityEvents.id));

  return {
    app,
    db: handle.db,
    config,
    mailer,
    clock,
    async clockTo(at) {
      clock.now = at;
      await handle.db.update(sessions).set({
        createdAt: new Date(at - 60_000),
        lastSeenAt: new Date(at - 60_000),
        // Better Auth goes by the computer's own clock and our checks by this one, so it's ahead of
        // both. Otherwise a test set on a day would fail once that day has passed.
        expiresAt: new Date(Math.max(at, Date.now()) + 8 * 60 * 60_000),
      });
    },
    async reset() {
      await truncateAllTables(testMigrateLogin());
      clock.now = Date.now();
      logLines.length = 0;
      mailer.sent.length = 0;
      devices.clear();
    },
    async close() {
      await app.close();
      await truncateAllTables(testMigrateLogin());
      await handle.close();
      if (options.storageDir === undefined) await rm(storageDir, { recursive: true, force: true });
    },
    async addCompany(slug, name, country = 'SE') {
      const id = randomUUID();
      await handle.db.insert(companies).values({
        id,
        slug,
        slugSkeleton: slug,
        name,
        country,
        createdAt: new Date(clock.now),
      });
      return id;
    },
    async addPerson(name, email, { twoFactor = true } = {}) {
      const id = randomUUID();
      const at = new Date(clock.now);
      await handle.db
        .insert(users)
        .values({ id, name, email, emailVerified: true, createdAt: at, updatedAt: at });
      await handle.db.insert(accounts).values({
        id: randomUUID(),
        accountId: id,
        providerId: 'credential',
        userId: id,
        password: passwordHash,
        createdAt: at,
        updatedAt: at,
      });
      if (!twoFactor) return { id, email };
      const { secret } = await giveTwoFactor(handle.db, config, { id, email });
      return { id, email, secret };
    },
    async addMember(companyId, userId, role) {
      const id = randomUUID();
      await handle.db
        .insert(memberships)
        .values({ id, companyId, userId, role, createdAt: new Date(clock.now) });
      return id;
    },
    request,
    async signIn(workspace, person, { ip, newDevice = false, device: given } = {}) {
      const device = newDevice ? undefined : (given ?? devices.get(person.id));
      const withDevice = device === undefined ? [] : [device];
      const first = await request('POST', `/api/c/${workspace}/session`, {
        cookies: withDevice,
        payload: { email: person.email, password: testPassword, language: 'en' },
        ...(ip === undefined ? {} : { ip }),
      });
      expect(first.statusCode, `sign-in as ${person.email}`).toBe(200);
      let last = first;
      if (person.secret !== undefined) {
        last = await request('POST', `/api/c/${workspace}/session/2fa`, {
          cookies: [cookieFrom(first, 'erp_2fa') ?? '', ...withDevice],
          payload: { method: 'totp', code: totpCode(person.secret) },
          ...(ip === undefined ? {} : { ip }),
        });
        expect(last.statusCode, `code as ${person.email}`).toBe(200);
      }
      const handed = cookieFrom(last, 'erp_device');
      if (handed !== undefined) devices.set(person.id, handed);
      return cookieFrom(last, 'erp_session') ?? '';
    },
    deviceOf: (person) => devices.get(person.id),
    async reauthenticate(workspace, session, person) {
      if (person.secret === undefined) throw new Error(`${person.email} has no 2FA`);
      const res = await request('POST', `/api/c/${workspace}/reauth`, {
        cookies: [session],
        payload: { method: 'totp', code: totpCode(person.secret) },
      });
      expect(res.statusCode, `re-authentication as ${person.email}`).toBe(204);
    },
    events: (name) => logLines.filter((line) => line.includes(`"securityEvent":"${name}"`)),
    logText: () => logLines.join(''),
    stored,
    async storedDuring(name, act) {
      const before = new Set((await stored(name)).map((event) => event.id));
      await act();
      return (await stored(name)).filter((event) => !before.has(event.id));
    },
  };
}
