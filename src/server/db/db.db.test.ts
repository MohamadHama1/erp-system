// Database layer against real MariaDB (T07): least-privilege users (DB-1), parameterized
// queries (INP-3), UTC storage, and the health check.
import { and, eq } from 'drizzle-orm';
import mysql from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  countAllRows,
  testAppLogin,
  testMigrateLogin,
  truncateAllTables,
} from '../../../tests/setup/db.ts';
import { buildApp } from '../app.ts';
import { loadConfig, type DatabaseConfig } from '../config/env.ts';
import { loggedError } from '../logger.ts';
import { createDatabase, type DatabaseHandle } from './client.ts';
import { rateLimitCounters } from './schema/index.ts';

let appLogin: DatabaseConfig;
let migrateLogin: DatabaseConfig;
let handle: DatabaseHandle;

beforeAll(() => {
  appLogin = testAppLogin();
  migrateLogin = testMigrateLogin();
  handle = createDatabase(appLogin);
});

beforeEach(async () => {
  await truncateAllTables(migrateLogin);
});

afterAll(async () => {
  await truncateAllTables(migrateLogin);
  await handle.close();
});

/** Runs one statement as the app user and returns the MariaDB error code, or 'ok'. */
async function asAppUser(statement: string, values: unknown[] = []): Promise<string> {
  const connection = await mysql.createConnection({
    host: appLogin.host,
    port: appLogin.port,
    user: appLogin.user,
    password: appLogin.password,
    database: appLogin.name,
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

const row = (bucket: string) => ({
  bucket,
  windowStart: new Date('2026-11-28T12:00:00.000Z'),
  hits: 1,
  expiresAt: new Date('2026-11-28T12:01:00.000Z'),
});

describe('migrations', () => {
  it('created every table in the test database', async () => {
    const connection = await mysql.createConnection({
      host: migrateLogin.host,
      port: migrateLogin.port,
      user: migrateLogin.user,
      password: migrateLogin.password,
      database: migrateLogin.name,
    });
    const [rows] = await connection.query<mysql.RowDataPacket[]>(
      'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ?',
      [migrateLogin.name],
    );
    await connection.end();
    // Sorted here: MariaDB's collation puts `_` after letters, JavaScript puts it before.
    expect(rows.map((r) => String(r.name)).sort()).toEqual([
      '__drizzle_migrations',
      'accounts',
      'appointment_people',
      'appointments',
      'companies',
      'company_profiles',
      'customer_notes',
      'customer_tags',
      'customers',
      'document_counters',
      'expenses',
      'invitations',
      'invoice_lines',
      'invoices',
      'job_runs',
      'known_devices',
      'leave_adjustments',
      'leave_requests',
      'login_throttles',
      'memberships',
      'notifications',
      'owner_countries',
      'password_reset_tokens',
      'project_members',
      'projects',
      'quote_lines',
      'quotes',
      'rate_limit_counters',
      'retired_workspaces',
      'security_events',
      'sessions',
      'signup_requests',
      'staff_profiles',
      'task_comments',
      'tasks',
      'two_factors',
      'users',
      'verifications',
    ]);
  });
});

describe('least privilege (DB-1)', () => {
  it('the app user can read and write data', async () => {
    await handle.db.insert(rateLimitCounters).values(row('ip:203.0.113.7'));
    await handle.db
      .update(rateLimitCounters)
      .set({ hits: 2 })
      .where(eq(rateLimitCounters.bucket, 'ip:203.0.113.7'));
    const found = await handle.db.select().from(rateLimitCounters);
    expect(found).toHaveLength(1);
    expect(found[0]?.hits).toBe(2);
    await handle.db.delete(rateLimitCounters);
    expect(await handle.db.select().from(rateLimitCounters)).toHaveLength(0);
  });

  it.each([
    ['DROP TABLE', 'DROP TABLE rate_limit_counters'],
    ['TRUNCATE', 'TRUNCATE TABLE rate_limit_counters'],
    ['CREATE TABLE', 'CREATE TABLE sneaky (id INT)'],
    ['ALTER TABLE', 'ALTER TABLE rate_limit_counters ADD COLUMN sneaky INT'],
    ['CREATE INDEX', 'CREATE INDEX sneaky ON rate_limit_counters (hits)'],
    ['GRANT', "GRANT SELECT ON *.* TO 'erp_app'@'localhost'"],
    ['CREATE USER', "CREATE USER 'sneaky'@'localhost' IDENTIFIED BY 'x'"],
    // Locally the same users serve erp_dev and erp_test, so this checks a database with no grant.
    ['read a database it has no rights on', 'SELECT COUNT(*) FROM mysql.user'],
  ])('the app user cannot %s', async (_label, statement) => {
    const result = await asAppUser(statement);
    expect(result).not.toBe('ok');
    expect(result).toMatch(/DENIED|ER_SPECIFIC_ACCESS/);
  });
});

describe('parameterized queries (INP-3)', () => {
  it.each(["' OR 1=1 --", "x'); DROP TABLE rate_limit_counters; --", 'Robert"); --'])(
    'stores %j as plain text and matches only itself',
    async (payload) => {
      await handle.db.insert(rateLimitCounters).values([row(payload), row('ip:198.51.100.1')]);
      const found = await handle.db
        .select()
        .from(rateLimitCounters)
        .where(eq(rateLimitCounters.bucket, payload));
      expect(found.map((r) => r.bucket)).toEqual([payload]);
      // The table still exists and still holds both rows.
      expect(await handle.db.select().from(rateLimitCounters)).toHaveLength(2);
    },
  );

  it('refuses multiple statements in one query', async () => {
    const result = await asAppUser('SELECT 1; SELECT 2');
    expect(result).toBe('ER_PARSE_ERROR');
  });
});

describe('a failed query in the logs (LOG-2)', () => {
  it('is named without the values it held, as MariaDB’s own words would repeat them', async () => {
    const bucket = 'ip:secret-203.0.113.7';
    await handle.db.insert(rateLimitCounters).values(row(bucket));
    const error: unknown = await handle.db
      .insert(rateLimitCounters)
      .values(row(bucket))
      .then(
        () => undefined,
        (reason: unknown) => reason,
      );
    // Both hold it, which is why neither may be logged as it is.
    expect((error as Error).message).toContain(bucket);
    expect(((error as Error).cause as Error).message).toContain(bucket);
    const line = JSON.stringify(loggedError(error));
    expect(line).not.toContain('secret');
    expect(line).toContain('insert into `rate_limit_counters`');
    expect(line).toContain('ER_DUP_ENTRY');
  });
});

describe('many questions at once', () => {
  // Twenty people saving in the same moment ask about 60, and a save that can't read back what it
  // just stored answers with an error, so the person saves it twice (found at Checkpoint F).
  it('waits for a free connection instead of refusing', async () => {
    const answers = await Promise.all(
      Array.from({ length: 200 }, () => handle.db.$count(rateLimitCounters)),
    );
    expect(answers).toEqual(answers.map(() => 0));
  });
});

describe('times are stored in UTC', () => {
  it('reads back exactly the instant that was written', async () => {
    const instant = new Date('2026-03-29T00:59:59.123Z'); // just before the EU daylight-saving switch
    await handle.db
      .insert(rateLimitCounters)
      .values({ ...row('utc'), windowStart: instant, expiresAt: instant });
    const [found] = await handle.db
      .select()
      .from(rateLimitCounters)
      .where(and(eq(rateLimitCounters.bucket, 'utc'), eq(rateLimitCounters.windowStart, instant)));
    expect(found?.windowStart.toISOString()).toBe('2026-03-29T00:59:59.123Z');
  });
});

describe('/api/health with a database', () => {
  it('answers ok when the database answers', async () => {
    const app = await buildApp(loadConfig({ NODE_ENV: 'test' }), { database: handle });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    await app.close();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('answers 503 with no details when the database is unreachable', async () => {
    const broken = createDatabase({ ...appLogin, password: 'x'.repeat(32) }); // wrong password
    const app = await buildApp(loadConfig({ NODE_ENV: 'test' }), { database: broken });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    await app.close();
    await broken.close();
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: 'unavailable' });
    expect(res.body).not.toMatch(/erp_|denied|password|mariadb|mysql/i);
  });
});

describe('cleanup', () => {
  it('leaves no data behind once a file is done', async () => {
    await handle.db.insert(rateLimitCounters).values(row('leftover'));
    await truncateAllTables(migrateLogin);
    expect(await countAllRows(migrateLogin)).toBe(0);
  });
});
