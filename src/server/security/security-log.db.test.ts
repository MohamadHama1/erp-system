// The stored security log (LOG-1, LOG-2, LOG-4, SPEC-identity §11 and "T24: design"): every event is
// stored with LOG-1's fields before the answer goes out, only allowlisted details are kept, floods
// store one row a minute, the table refuses edits and young deletes from the app's database user,
// and the cleanup removes only events over 90 days old.
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import mysql from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testAppLogin, testMigrateLogin, truncateAllTables } from '../../../tests/setup/db.ts';
import { memoryStore } from '../../../tests/setup/rate-limit.ts';
import { buildApp } from '../app.ts';
import { loadConfig } from '../config/env.ts';
import { createDatabase, type DatabaseHandle } from '../db/client.ts';
import { securityEvents } from '../db/schema/index.ts';
import { loggerOptions } from '../logger.ts';
import { logSecurityEvent, setSecurityActor, type SecurityDetails } from './events.ts';
import { deleteExpiredSecurityEvents, type SecurityLogOptions } from './security-log.ts';

const config = loadConfig({ NODE_ENV: 'test', APP_ORIGIN: 'https://erp.example.com' });
const day = 24 * 60 * 60_000;
let handle: DatabaseHandle;

beforeAll(() => {
  handle = createDatabase(testAppLogin());
});

beforeEach(async () => {
  await truncateAllTables(testMigrateLogin());
});

afterAll(async () => {
  await truncateAllTables(testMigrateLogin());
  await handle.close();
});

interface TestApp {
  app: FastifyInstance;
  logLines: string[];
  clock: { now: number };
}

/**
 * An app with the security log and two routes: one logs the event it's told to, as the person and
 * company it's told, and one is a write (so a request without a CSRF token is refused).
 */
async function appWithLog(log: Partial<SecurityLogOptions> = {}): Promise<TestApp> {
  const logLines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const clock = { now: Date.now() };
  const app = await buildApp(config, {
    logger: { ...loggerOptions('info'), stream },
    securityLog: { db: handle.db, now: () => new Date(clock.now), ...log },
  });
  app.post('/api/test/event', { config: { access: 'public' } }, (request) => {
    const body = request.body as { actor?: boolean; details?: SecurityDetails };
    if (body.actor === true)
      setSecurityActor(request, { userId: 'user-1', companyId: 'company-1' });
    logSecurityEvent(request, 'access_denied', 'blocked', body.details ?? {});
    return { ok: true };
  });
  await app.ready();
  return { app, logLines, clock };
}

/** A write with the CSRF cookie, token and Origin a browser sends (SES-3). */
async function postEvent(t: TestApp, body: object, ip = '203.0.113.7') {
  const tokenRes = await t.app.inject({ method: 'GET', url: '/api/csrf-token', remoteAddress: ip });
  const { token } = tokenRes.json<{ token: string }>();
  const cookie = [tokenRes.headers['set-cookie']].flat()[0]?.split(';')[0] ?? '';
  return t.app.inject({
    method: 'POST',
    url: '/api/test/event?secret=never-logged',
    remoteAddress: ip,
    headers: {
      origin: config.appOrigin,
      cookie,
      'x-csrf-token': token,
      'user-agent': 'Mozilla/5.0 (test browser)',
    },
    payload: body,
  });
}

const stored = () =>
  handle.db.select().from(securityEvents).orderBy(securityEvents.createdAt, securityEvents.id);

describe('storing events (LOG-1)', () => {
  it('stores each event with its time, name, outcome, person, IP, user agent and request ID', async () => {
    const t = await appWithLog();
    const res = await postEvent(t, { actor: true, details: { permission: 'members:manage' } });
    // Read straight after the answer: the event was stored before it went out.
    const rows = await stored();
    await t.app.close();
    expect(res.statusCode).toBe(200);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      event: 'access_denied',
      outcome: 'blocked',
      userId: 'user-1',
      companyId: 'company-1',
      targetUserId: null,
      ip: '203.0.113.7',
      userAgent: 'Mozilla/5.0 (test browser)',
      requestId: res.headers['x-request-id'],
      method: 'POST',
      path: '/api/test/event',
      details: { permission: 'members:manage' },
    });
    expect(rows[0]?.createdAt.getTime()).toBe(t.clock.now);
  });

  it('stores an event from before sign-in without a company or person', async () => {
    const t = await appWithLog();
    await postEvent(t, {});
    const rows = await stored();
    await t.app.close();
    expect(rows[0]).toMatchObject({ companyId: null, userId: null, targetUserId: null });
  });

  it('stores who acted, their company and whom it was about in their own columns', async () => {
    const t = await appWithLog();
    await postEvent(t, {
      actor: true,
      details: { userId: 'owner-2', companyId: 'company-2', memberId: 'member-3', role: 'owner' },
    });
    const rows = await stored();
    await t.app.close();
    expect(rows[0]).toMatchObject({
      userId: 'owner-2',
      companyId: 'company-2',
      targetUserId: 'member-3',
      details: { role: 'owner' },
    });
  });
});

describe('redaction (LOG-2)', () => {
  it('keeps only allowlisted details, masks emails again and cuts long text, in the table and the log', async () => {
    const t = await appWithLog();
    await postEvent(t, {
      details: {
        email: 'anna.berg@example.com',
        reason: 'x'.repeat(300),
        password: 'hunter2-not-stored',
        token: 'token-not-stored',
        sessionId: 'session-not-stored',
      },
    });
    const rows = await stored();
    const line = t.logLines.find((l) => l.includes('"securityEvent":"access_denied"')) ?? '';
    await t.app.close();
    expect(rows[0]?.details).toEqual({ email: 'a***@example.com', reason: 'x'.repeat(100) });
    for (const secret of ['hunter2', 'token-not-stored', 'session-not-stored', 'anna.berg']) {
      expect(JSON.stringify(rows[0])).not.toContain(secret);
      expect(line).not.toContain(secret);
    }
    expect(line).not.toContain('never-logged'); // the query string
    expect(line).toContain('"email":"a***@example.com"');
  });
});

describe('floods', () => {
  it('stores one refused request per IP, person and minute, and logs every one', async () => {
    const t = await appWithLog();
    t.clock.now = Date.UTC(2026, 11, 11, 12, 0, 0); // the start of a minute
    const refused = () =>
      t.app.inject({
        method: 'POST',
        url: '/api/test/event',
        remoteAddress: '198.51.100.9',
        payload: {},
      });
    for (let i = 0; i < 50; i += 1) expect((await refused()).statusCode).toBe(403);
    expect(await stored()).toHaveLength(1);
    expect(t.logLines.filter((l) => l.includes('"securityEvent":"origin_rejected"'))).toHaveLength(
      50,
    );

    // Another IP is stored too, and so is the same IP a minute later.
    t.clock.now += 1;
    await t.app.inject({ method: 'POST', url: '/api/test/event', remoteAddress: '198.51.100.10' });
    t.clock.now += 60_000;
    await refused();
    const rows = await stored();
    await t.app.close();
    expect(rows.map((row) => [row.event, row.ip])).toEqual([
      ['origin_rejected', '198.51.100.9'],
      ['origin_rejected', '198.51.100.10'],
      ['origin_rejected', '198.51.100.9'],
    ]);
  });

  it('stores every one of an event that isn’t noisy', async () => {
    const app = await buildApp(config, { securityLog: { db: handle.db } });
    app.get('/api/test/reset', { config: { access: 'public' } }, (request) => {
      logSecurityEvent(request, 'password_reset_completed', 'succeeded', { sessionsEnded: 1 });
      return {};
    });
    await app.ready();
    for (let i = 0; i < 3; i += 1) {
      await app.inject({ method: 'GET', url: '/api/test/reset', remoteAddress: '192.0.2.4' });
    }
    await app.close();
    expect((await stored()).filter((r) => r.event === 'password_reset_completed')).toHaveLength(3);
  });
});

describe('when the database refuses', () => {
  it('still answers, and the app log keeps the event and says it wasn’t stored', async () => {
    const broken = createDatabase({ ...testAppLogin(), password: 'not-the-password' });
    const logLines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        logLines.push(chunk.toString('utf8'));
        callback();
      },
    });
    const app = await buildApp(config, {
      logger: { ...loggerOptions('info'), stream },
      securityLog: { db: broken.db },
    });
    app.get('/api/test/event', { config: { access: 'public' } }, (request) => {
      logSecurityEvent(request, 'logout', 'succeeded');
      return { ok: true };
    });
    await app.ready();
    const res = await app.inject({ method: 'GET', url: '/api/test/event' });
    await app.close();
    await broken.close();
    expect(res.statusCode).toBe(200);
    expect(logLines.some((l) => l.includes('"securityEvent":"logout"'))).toBe(true);
    const failure = logLines.find((l) => l.includes('security event not stored: logout')) ?? '';
    expect(failure).toContain('"dbError":"ER_ACCESS_DENIED_ERROR"');
    expect(failure).not.toContain('not-the-password');
  });
});

describe('the lock (LOG-4)', () => {
  /** Runs one statement as the app's database user, and returns MariaDB's error code or 'ok'. */
  async function asAppUser(statement: string, values: unknown[] = []): Promise<string> {
    const login = testAppLogin();
    const connection = await mysql.createConnection({
      host: login.host,
      port: login.port,
      user: login.user,
      password: login.password,
      database: login.name,
    });
    try {
      await connection.query(statement, values);
      return 'ok';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown error';
    } finally {
      await connection.end();
    }
  }

  async function addEvent(event: string, ageInDays: number): Promise<string> {
    const id = randomUUID();
    await handle.db.insert(securityEvents).values({
      id,
      createdAt: new Date(Date.now() - ageInDays * day),
      event,
      outcome: 'succeeded',
      ip: '192.0.2.1',
      userAgent: 'test',
      requestId: 'request-1',
      method: 'POST',
      path: '/api/test',
      details: {},
    });
    return id;
  }

  it('refuses every edit, even of an old event', async () => {
    const young = await addEvent('role_changed', 1);
    const old = await addEvent('role_changed', 120);
    expect(
      await asAppUser('UPDATE security_events SET outcome = ? WHERE id = ?', ['failed', young]),
    ).toBe('ER_SIGNAL_EXCEPTION');
    expect(
      await asAppUser('UPDATE security_events SET outcome = ? WHERE id = ?', ['failed', old]),
    ).toBe('ER_SIGNAL_EXCEPTION');
    expect((await stored()).map((row) => row.outcome)).toEqual(['succeeded', 'succeeded']);
  });

  it('refuses to delete an event younger than 90 days, and the whole statement with it', async () => {
    await addEvent('role_changed', 89);
    await addEvent('role_changed', 91);
    expect(await asAppUser('DELETE FROM security_events')).toBe('ER_SIGNAL_EXCEPTION');
    expect(await stored()).toHaveLength(2);
  });

  it.each([
    ['empty the table', 'TRUNCATE TABLE security_events'],
    ['drop the table', 'DROP TABLE security_events'],
    ['drop a trigger', 'DROP TRIGGER security_events_no_update'],
    [
      'add a trigger',
      'CREATE TRIGGER sneaky BEFORE INSERT ON security_events FOR EACH ROW SET NEW.outcome = NEW.outcome',
    ],
  ])('the app user can’t %s', async (_label, statement) => {
    await addEvent('role_changed', 1);
    expect(await asAppUser(statement)).toMatch(/DENIED/);
    expect(await stored()).toHaveLength(1);
  });

  it('the cleanup deletes only events more than 90 days old', async () => {
    const kept = await addEvent('role_changed', 89);
    await addEvent('role_changed', 91);
    await addEvent('login_failed', 400);
    expect(await deleteExpiredSecurityEvents(handle.db)).toBe(2);
    expect((await stored()).map((row) => row.id)).toEqual([kept]);
  });

  it('cleans up when the app starts, when it’s set to', async () => {
    await addEvent('role_changed', 91);
    const kept = await addEvent('role_changed', 1);
    const t = await appWithLog({ cleanupEveryMs: 60 * 60_000 });
    await t.app.close();
    expect((await stored()).map((row) => row.id)).toEqual([kept]);
  });

  it('doesn’t clean up unless it’s set to', async () => {
    await addEvent('role_changed', 91);
    const t = await appWithLog();
    await t.app.close();
    expect(await stored()).toHaveLength(1);
  });
});

describe('starting the app', () => {
  it('refuses to start without a security log outside tests', async () => {
    await expect(
      buildApp({ ...config, nodeEnv: 'development' }, { rateLimitStore: memoryStore() }),
    ).rejects.toThrow(/security log is required/);
  });
});
