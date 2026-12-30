// The database-backed rate-limit store against real MariaDB (RATE-1, §7): counts in the database,
// survives a restart, fails closed, never stores IPs, and cleans up expired windows.
import { Writable } from 'node:stream';
import { lt } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testAppLogin, testMigrateLogin, truncateAllTables } from '../../../tests/setup/db.ts';
import { buildApp } from '../app.ts';
import { loadConfig, type DatabaseConfig } from '../config/env.ts';
import { createDatabase, type DatabaseHandle } from '../db/client.ts';
import { rateLimitCounters } from '../db/schema/index.ts';
import { loggerOptions } from '../logger.ts';
import { databaseStore, deleteExpiredCounters, generalLimit, overLimitFor } from './rate-limit.ts';

// Production mode, so nothing falls back to the in-memory store.
const config = {
  ...loadConfig({ NODE_ENV: 'test' }),
  nodeEnv: 'production' as const,
  trustProxyHops: 1,
};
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

const from = (ip: string) => ({
  method: 'GET' as const,
  url: '/api/health',
  remoteAddress: '127.0.0.1',
  headers: { 'x-forwarded-for': ip },
});

/**
 * The store counts in fixed windows aligned to the clock (a new one every whole minute). A fixed
 * time 30 seconds into a minute keeps every request of a test in one window. With the real clock,
 * a test that crossed a minute boundary started counting again and failed now and then (CI, T18).
 */
const midWindow = () => new Date('2026-11-30T12:00:30.000Z');

async function appOn(database: DatabaseHandle, logLines?: string[]) {
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines?.push(chunk.toString('utf8'));
      callback();
    },
  });
  const app = await buildApp(config, {
    rateLimitStore: databaseStore(database.db, midWindow),
    securityLog: { db: database.db },
    ...(logLines === undefined ? {} : { logger: { ...loggerOptions('info'), stream } }),
  });
  await app.ready();
  return app;
}

describe('database rate-limit store', () => {
  it('keeps the count in rate_limit_counters, without the IP address', async () => {
    const app = await appOn(handle);
    for (let i = 0; i < 3; i++) await app.inject(from('203.0.113.7'));
    await app.close();

    const rows = await handle.db.select().from(rateLimitCounters);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.hits).toBe(3);
    expect(rows[0]?.bucket).toMatch(/^all:[0-9a-f]{32}$/);
    expect(JSON.stringify(rows)).not.toContain('203.0.113.7');
  });

  it('answers the 101st request with 429, and the count survives a restart', async () => {
    const first = await appOn(handle);
    for (let i = 0; i < generalLimit.max; i++) {
      expect((await first.inject(from('203.0.113.7'))).statusCode).toBe(200);
    }
    await first.close();

    // A new app instance (a restart, or a second process) sees the same count.
    const second = await appOn(handle);
    const blocked = await second.inject(from('203.0.113.7'));
    await second.close();
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('fails closed: when the database is unreachable, requests get 503', async () => {
    const broken = createDatabase({ ...appLogin, password: 'z'.repeat(32) }); // wrong password
    const logLines: string[] = [];
    const app = await appOn(broken, logLines);
    const res = await app.inject(from('203.0.113.7'));
    await app.close();
    await broken.close();
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      error: { code: 'SERVICE_UNAVAILABLE', message: 'Temporarily unavailable' },
    });
    expect(res.body).not.toMatch(/erp_|denied|password|mariadb|mysql/i);
    // LOG-1: logged, though the same broken database can't store it.
    expect(logLines.some((l) => l.includes('"securityEvent":"rate_limit_store_unavailable"'))).toBe(
      true,
    );
  });

  it('deletes windows that have ended, and keeps current ones', async () => {
    const now = new Date('2026-11-28T12:00:00.000Z');
    await handle.db.insert(rateLimitCounters).values([
      {
        bucket: 'all:old',
        windowStart: new Date('2026-11-28T11:58:00.000Z'),
        hits: 5,
        expiresAt: new Date('2026-11-28T11:59:00.000Z'),
      },
      {
        bucket: 'all:current',
        windowStart: new Date('2026-11-28T12:00:00.000Z'),
        hits: 1,
        expiresAt: new Date('2026-11-28T12:01:00.000Z'),
      },
    ]);
    await deleteExpiredCounters(handle.db, now);
    const left = await handle.db.select().from(rateLimitCounters);
    expect(left.map((r) => r.bucket)).toEqual(['all:current']);
    expect(
      await handle.db.select().from(rateLimitCounters).where(lt(rateLimitCounters.expiresAt, now)),
    ).toEqual([]);
  });
});

describe('a limit with one window of its own (T24d)', () => {
  it('counts from its start to its end, over the hour, and says how long is left', async () => {
    const start = new Date('2026-12-30T11:20:00.000Z');
    const at = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
    const hit = (value: string, minutes: number) =>
      overLimitFor(
        handle.db,
        {
          scope: 'demo-uploads',
          value,
          max: 2,
          timeWindow: { from: start, until: at(120) },
          hashKey: Buffer.alloc(32, 7),
        },
        at(minutes),
      );
    expect(await hit('one', 5)).toBeUndefined();
    expect(await hit('one', 65)).toBeUndefined(); // the next hour, the same window
    expect(await hit('one', 90)).toBe(30 * 60_000);
    expect(await hit('two', 90)).toBeUndefined(); // a window for each value

    const rows = await handle.db.select().from(rateLimitCounters);
    expect(rows.map((row) => row.expiresAt)).toEqual([at(120), at(120)]);
    expect(JSON.stringify(rows)).not.toMatch(/"one"|"two"/);
  });
});
