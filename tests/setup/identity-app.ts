// Test helper: the app with identity on the test database, and what a test needs to act as people
// in it: companies, people with or without 2FA, memberships, requests as a browser makes them,
// signing in with the code, re-authenticating, and the security events logged. Each test file
// makes one, and calls `reset()` before each test.
import { randomBytes, randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { expect } from 'vitest';
import { buildApp } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config/env.ts';
import { createDatabase, type Database } from '../../src/server/db/client.ts';
import {
  accounts,
  companies,
  memberships,
  users,
  type Role,
} from '../../src/server/db/schema/index.ts';
import { loggerOptions } from '../../src/server/logger.ts';
import { memoryMailer } from '../../src/server/mail/mailer.ts';
import { hashPassword } from '../../src/server/modules/identity/passwords.ts';
import { csrfHeaders } from './csrf.ts';
import { testAppLogin, testMigrateLogin, truncateAllTables } from './db.ts';
import { totpCode } from './totp.ts';
import { giveTwoFactor } from './two-factor.ts';

/** Everyone's password in these tests: random for each run, so no password sits in the code. */
export const testPassword = randomBytes(18).toString('base64url');

type Method = 'GET' | 'HEAD' | 'POST' | 'DELETE';
interface RequestOptions {
  /** `name=value` cookies, such as a session. */
  cookies?: string[];
  payload?: object;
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
  /** Empties every table, the logs and the sent emails. */
  reset(): Promise<void>;
  close(): Promise<void>;
  addCompany(slug: string, name: string): Promise<string>;
  addPerson(name: string, email: string, options?: { twoFactor?: boolean }): Promise<Person>;
  addMember(companyId: string, userId: string, role: Role): Promise<string>;
  /** A request as a browser makes it: a write carries the CSRF token and Origin (SES-3). */
  request(method: Method, url: string, options?: RequestOptions): Promise<LightMyRequestResponse>;
  /** Signs in with the password, then the code for someone with 2FA: the session cookie. */
  signIn(workspace: string, person: Person): Promise<string>;
  /** Confirms a code again on this session, for the actions that need it (ADM-2). */
  reauthenticate(workspace: string, session: string, person: Person): Promise<void>;
  /** The security events of this name logged since the last reset, as JSON lines. */
  events(name: string): string[];
}

function cookieFrom(res: LightMyRequestResponse, name: string): string | undefined {
  const header = [res.headers['set-cookie'] ?? []].flat().find((c) => c.startsWith(`${name}=`));
  return header?.split(';')[0];
}

export async function createIdentityApp(): Promise<IdentityApp> {
  const config = loadConfig({ NODE_ENV: 'test', APP_ORIGIN: 'https://erp.example.com' });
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
    identity: { db: handle.db, mailer, now: () => new Date(clock.now) },
  });
  await app.ready();
  const passwordHash = await hashPassword(testPassword);
  let nextIp = 1;

  // Each request comes from its own address, so the per-IP limits never get in the way.
  const freshIp = () => {
    nextIp += 1;
    return `10.40.${Math.floor(nextIp / 250)}.${nextIp % 250}`;
  };

  const request: IdentityApp['request'] = async (method, url, { cookies = [], payload } = {}) => {
    const ip = freshIp();
    const headers: Record<string, string> =
      method === 'GET' || method === 'HEAD' ? {} : await csrfHeaders(app, config.appOrigin, ip);
    const cookie = [headers.cookie, ...cookies].filter(Boolean).join('; ');
    if (cookie !== '') headers.cookie = cookie;
    return app.inject({
      method,
      url,
      remoteAddress: ip,
      headers,
      ...(payload === undefined ? {} : { payload }),
    });
  };

  return {
    app,
    db: handle.db,
    config,
    mailer,
    clock,
    async reset() {
      await truncateAllTables(testMigrateLogin());
      clock.now = Date.now();
      logLines.length = 0;
      mailer.sent.length = 0;
    },
    async close() {
      await app.close();
      await truncateAllTables(testMigrateLogin());
      await handle.close();
    },
    async addCompany(slug, name) {
      const id = randomUUID();
      await handle.db.insert(companies).values({
        id,
        slug,
        slugSkeleton: slug,
        name,
        country: 'SE',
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
    async signIn(workspace, person) {
      const first = await request('POST', `/api/c/${workspace}/session`, {
        payload: { email: person.email, password: testPassword, language: 'en' },
      });
      expect(first.statusCode, `sign-in as ${person.email}`).toBe(200);
      if (person.secret === undefined) return cookieFrom(first, 'erp_session') ?? '';
      const second = await request('POST', `/api/c/${workspace}/session/2fa`, {
        cookies: [cookieFrom(first, 'erp_2fa') ?? ''],
        payload: { method: 'totp', code: totpCode(person.secret) },
      });
      expect(second.statusCode, `code as ${person.email}`).toBe(200);
      return cookieFrom(second, 'erp_session') ?? '';
    },
    async reauthenticate(workspace, session, person) {
      if (person.secret === undefined) throw new Error(`${person.email} has no 2FA`);
      const res = await request('POST', `/api/c/${workspace}/reauth`, {
        cookies: [session],
        payload: { method: 'totp', code: totpCode(person.secret) },
      });
      expect(res.statusCode, `re-authentication as ${person.email}`).toBe(204);
    },
    events: (name) => logLines.filter((line) => line.includes(`"securityEvent":"${name}"`)),
  };
}
