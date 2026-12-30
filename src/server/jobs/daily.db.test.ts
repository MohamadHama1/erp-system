// The daily job (SPEC-privacy §9–§11): the runner, and POST /api/jobs/daily that hPanel's cron
// calls with JOBS_TOKEN.
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type mysql from 'mysql2/promise';
import { desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testAppLogin } from '../../../tests/setup/db.ts';
import { createIdentityApp, type IdentityApp } from '../../../tests/setup/identity-app.ts';
import { demoLifetimeMs } from '../../shared/identity/demo.ts';
import { createDatabase, type DatabaseHandle } from '../db/client.ts';
import { companies, jobRuns } from '../db/schema/index.ts';
import { createDemos } from '../modules/identity/demo.ts';
import { seedDemoCompanies } from '../modules/identity/seed.ts';
import {
  dailyJobName,
  failureCode,
  JobAlreadyRunning,
  missedNightMs,
  runDailyJob,
  type DailyJobOptions,
  type OpsEmail,
} from './daily.ts';
import { bearerMatches, jobCallsPerHour } from './routes.ts';

const hour = 60 * 60_000;
const backupKey = randomBytes(32).toString('base64');
const jobsToken = randomBytes(32).toString('base64url');
const opsAlertEmail = 'ops@erp.example.com';

let t: IdentityApp;
let handle: DatabaseHandle;
let storageDir: string;
let held: mysql.Connection | undefined;

beforeAll(async () => {
  storageDir = await mkdtemp(join(tmpdir(), 'erp-daily-'));
  handle = createDatabase(testAppLogin());
  t = await createIdentityApp({ storageDir, jobs: { backupKey, jobsToken, opsAlertEmail } });
});
beforeEach(async () => {
  await t.reset();
  await rm(join(storageDir, 'backups'), { recursive: true, force: true });
  if (held !== undefined) await held.end();
  held = undefined;
});
afterAll(async () => {
  if (held !== undefined) await held.end();
  await t.close();
  await handle.close();
  await rm(storageDir, { recursive: true, force: true });
});

/** Holds the daily job's lock on a connection of its own, as a run in progress does. */
async function holdTheLock(): Promise<void> {
  held = await handle.exactConnection();
  await held.query('SELECT GET_LOCK(?, 0)', ['erp-system:daily-job']);
}

function runner(overrides: Partial<DailyJobOptions> = {}) {
  const alerts: OpsEmail[] = [];
  const errors: string[] = [];
  const options: DailyJobOptions = {
    db: handle.db,
    exactConnection: handle.exactConnection,
    storageDir,
    backupKey,
    cleanUpDemos: () => Promise.resolve(0),
    alert: (email) => {
      alerts.push(email);
      return Promise.resolve();
    },
    log: { error: (_details, message) => errors.push(message) },
    now: () => new Date(t.clock.now),
    ...overrides,
  };
  return { run: () => runDailyJob(options), alerts, errors };
}

const runs = () => handle.db.select().from(jobRuns).orderBy(desc(jobRuns.startedAt));

async function addRun(outcome: 'running' | 'succeeded' | 'failed', endedAgo: number) {
  const at = new Date(t.clock.now - endedAgo);
  const id = randomUUID();
  await handle.db.insert(jobRuns).values({
    id,
    name: dailyJobName,
    startedAt: new Date(at.getTime() - 60_000),
    finishedAt: outcome === 'running' ? null : at,
    outcome,
    steps: [],
  });
  return id;
}

describe('the daily job', () => {
  it('backs up, then runs every retention step, and records the run', async () => {
    await seedDemoCompanies(handle.db, new Date(t.clock.now));
    const job = runner();
    const result = await job.run();

    expect(result.outcome).toBe('succeeded');
    expect(result.steps.map((step) => step.step)).toEqual([
      'database-backup',
      'uploads-snapshot',
      'overdue-invoices',
      'demo-companies',
      'security-log',
      'sessions',
      'sign-in-steps',
      'sign-up-requests',
      'reset-links',
      'invitations',
      'sign-in-throttles',
      'devices-and-countries',
      'rate-limit-counters',
      'notifications',
      'leave',
      'appointments',
      'quotes-and-invoices',
      'expenses',
      'reserved-addresses',
      'orphan-uploads',
      'old-backups',
    ]);
    expect(result.steps.every((step) => step.ok)).toBe(true);
    expect(result.steps[0]?.count).toBeGreaterThan(10); // the demo companies' rows
    const day = new Date(t.clock.now).toISOString().slice(0, 10);
    expect(await readdir(join(storageDir, 'backups', 'db'))).toEqual([`${day}.jsonl.gz.enc`]);

    const [row] = await runs();
    expect(row).toMatchObject({ id: result.id, name: 'daily', outcome: 'succeeded' });
    expect(row?.finishedAt).toBeInstanceOf(Date);
    expect(row?.steps).toEqual(result.steps);
    expect(job.alerts).toEqual([]);
    expect(job.errors).toEqual([]);
  });

  it('without BACKUP_KEY, fails the backup, still runs the rest, and tells the operator', async () => {
    const job = runner({ backupKey: undefined });
    const result = await job.run();

    expect(result.outcome).toBe('failed');
    expect(result.steps[0]).toEqual({
      step: 'database-backup',
      ok: false,
      count: 0,
      error: 'BACKUP_KEY_MISSING',
    });
    expect(result.steps.slice(1).every((step) => step.ok)).toBe(true);
    expect((await runs())[0]?.outcome).toBe('failed');
    expect(job.alerts).toHaveLength(1);
    expect(job.alerts[0]?.subject).toBe('ERP System: the daily job failed');
    expect(job.alerts[0]?.text).toContain('database-backup (BACKUP_KEY_MISSING)');
    expect(job.errors).toEqual(['daily job: database-backup failed (BACKUP_KEY_MISSING)']);
  });

  it('keeps error codes only: no message, path or value reaches the row or the email', async () => {
    // A storage folder that is a file: every step that touches it fails with the OS's code.
    const notAFolder = join(storageDir, `not-a-folder-${randomUUID()}`);
    await writeFile(notAFolder, 'x');
    const job = runner({ storageDir: notAFolder });
    const result = await job.run();

    const failed = result.steps.filter((step) => !step.ok);
    expect(failed.map((step) => step.step)).toContain('database-backup');
    for (const step of failed) expect(step.error).toMatch(/^[A-Z][A-Z0-9_]{0,63}$/);
    const stored = JSON.stringify((await runs())[0]?.steps);
    const told = JSON.stringify(job.alerts) + job.errors.join('\n');
    for (const text of [stored, told]) {
      expect(text).not.toContain(notAFolder);
      expect(text).not.toContain(storageDir);
      expect(text).not.toContain(backupKey);
    }
  });

  it('runs once at a time: a second call while one runs is turned away', async () => {
    await holdTheLock();
    await expect(runner().run()).rejects.toBeInstanceOf(JobAlreadyRunning);
    expect(await runs()).toEqual([]);
    await held?.query('SELECT RELEASE_LOCK(?)', ['erp-system:daily-job']);
    expect((await runner().run()).outcome).toBe('succeeded');
  });

  it('marks a run that never finished as failed', async () => {
    const stuck = await addRun('running', 20 * hour);
    const result = await runner().run();
    const rows = await runs();
    expect(rows.find((row) => row.id === stuck)).toMatchObject({ outcome: 'failed' });
    expect(rows.find((row) => row.id === stuck)?.finishedAt).toBeInstanceOf(Date);
    expect(rows.find((row) => row.id === result.id)?.outcome).toBe('succeeded');
  });

  it('says a night was missed when the last good run is over 26 hours old', async () => {
    await addRun('succeeded', missedNightMs + 60_000);
    await addRun('failed', hour); // a failed run in between doesn't count as good
    const job = runner();
    const result = await job.run();
    expect(result.outcome).toBe('succeeded');
    expect(result.missedSince).toBeInstanceOf(Date);
    expect(job.alerts.map((alert) => alert.subject)).toEqual([
      'ERP System: the daily job missed a night',
    ]);
    expect(job.alerts[0]?.text).toContain('more than 26 hours earlier');
  });

  it('says nothing after a good run within 26 hours, or on the very first run', async () => {
    const first = runner();
    expect((await first.run()).missedSince).toBeUndefined();
    t.clock.now += 25 * hour;
    const next = runner();
    expect((await next.run()).missedSince).toBeUndefined();
    expect([...first.alerts, ...next.alerts]).toEqual([]);
  });

  it('still answers when the operator’s email fails, and logs that it did', async () => {
    const job = runner({
      backupKey: undefined,
      alert: () => Promise.reject(new Error('SMTP down')),
    });
    expect((await job.run()).outcome).toBe('failed');
    expect(job.errors).toContain('daily job: the operator’s email was not sent');
  });
});

describe('losing the job’s own connection', () => {
  it('is logged, and doesn’t hide the run’s outcome', async () => {
    let own: mysql.Connection | undefined;
    const job = runner({
      backupKey: undefined,
      exactConnection: async () => (own = await handle.exactConnection()),
      // Runs last, with the job's connection idle: the database closes it, as after a restart.
      alert: async () => {
        const { stream } = (own as unknown as { connection: { stream: Socket } }).connection;
        const closed = new Promise((resolve) => stream.once('close', resolve));
        const other = await handle.exactConnection();
        await other.query('KILL ?', [own?.threadId]);
        await other.end();
        await closed;
      },
    });
    expect((await job.run()).outcome).toBe('failed');
    expect((await runs())[0]?.outcome).toBe('failed');
    expect(job.errors).toContain('daily job: its database connection was lost');
    expect((await runner().run()).outcome).toBe('succeeded'); // the lock went with the connection
  });
});

describe('failureCode', () => {
  it('gives a code like ENOENT or the error’s name, never its message', () => {
    expect(failureCode(Object.assign(new Error('at C:\\secret'), { code: 'ENOENT' }))).toBe(
      'ENOENT',
    );
    expect(failureCode(Object.assign(new Error('x'), { code: 'ER_LOCK_DEADLOCK' }))).toBe(
      'ER_LOCK_DEADLOCK',
    );
    expect(failureCode(Object.assign(new Error('x'), { code: 'not a code: secret' }))).toBe(
      'Error',
    );
    // Drizzle wraps the database's error: the code is in its cause.
    const cause = Object.assign(new Error('x'), { code: 'ER_LOCK_DEADLOCK' });
    expect(failureCode(new Error('Failed query: … secret', { cause }))).toBe('ER_LOCK_DEADLOCK');
    expect(failureCode(new TypeError('secret value'))).toBe('TypeError');
    expect(failureCode('a string')).toBe('unknown');
    expect(failureCode(null)).toBe('unknown');
  });
});

describe('bearerMatches', () => {
  it('accepts exactly `Bearer <token>`', () => {
    expect(bearerMatches(`Bearer ${jobsToken}`, jobsToken)).toBe(true);
    for (const header of [
      undefined,
      '',
      jobsToken,
      `bearer ${jobsToken}`,
      `Bearer  ${jobsToken}`,
      `Bearer ${jobsToken} `,
      `Bearer ${jobsToken}x`,
      `Bearer ${jobsToken.slice(1)}`,
      `Basic ${jobsToken}`,
      `Bearer ${'a'.repeat(600)}`,
    ]) {
      expect(bearerMatches(header, jobsToken), String(header)).toBe(false);
    }
  });

  it('accepts nothing when no token is set', () => {
    expect(bearerMatches('Bearer ', undefined)).toBe(false);
    expect(bearerMatches(`Bearer ${jobsToken}`, undefined)).toBe(false);
  });
});

describe('POST /api/jobs/daily', () => {
  let nextIp = 1;
  const call = (headers: Record<string, string> = {}, extra: { payload?: string } = {}) => {
    nextIp += 1;
    return t.app.inject({
      method: 'POST',
      url: '/api/jobs/daily',
      remoteAddress: `10.77.0.${nextIp}`,
      headers,
      ...extra,
    });
  };
  const withToken = { authorization: `Bearer ${jobsToken}` };

  it('runs the job with the token alone: no session, cookie, CSRF token or Origin', async () => {
    const res = await call(withToken);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json<{ outcome: string; steps: { step: string; ok: boolean }[] }>();
    expect(body.outcome).toBe('succeeded');
    expect(body.steps).toHaveLength(21);
    expect(await runs()).toHaveLength(1);
    expect(t.mailer.sent).toEqual([]);
    expect(t.logText()).not.toContain(jobsToken);
  });

  it('answers a missing or wrong token as if the address didn’t exist, and logs it', async () => {
    const unknown = await t.app.inject({ method: 'POST', url: '/api/jobs/nightly' });
    const shape = (res: typeof unknown) => {
      const { error } = res.json<{ error: { code: string; message: string } }>();
      return [res.statusCode, error.code, error.message];
    };
    const wrong = `Bearer ${randomBytes(32).toString('base64url')}`;
    const attempts: Record<string, string>[] = [
      {},
      { authorization: wrong },
      { authorization: `Basic ${jobsToken}` },
    ];
    for (const headers of attempts) {
      expect(shape(await call(headers))).toEqual(shape(unknown));
    }
    expect(await runs()).toEqual([]);
    const reasons = t
      .events('job_trigger_refused')
      .map((line) => (JSON.parse(line) as { reason?: string }).reason);
    expect(reasons).toEqual(['no-token', 'wrong-token', 'wrong-token']);
    expect(await t.stored('job_trigger_refused')).toHaveLength(3);
    expect(t.logText()).not.toContain(wrong.slice(7));
  });

  it('deletes the demo companies whose time is over, in case their own job has stopped', async () => {
    const at = new Date(t.clock.now - demoLifetimeMs);
    const old = await createDemos(handle.db).open('SE', at);
    const young = await createDemos(handle.db).open('DE', new Date(at.getTime() + 60_000));
    const res = await call(withToken);
    const { steps } = res.json<{ steps: { step: string }[] }>();
    expect(steps).toContainEqual({ step: 'demo-companies', ok: true, count: 1 });
    const left = await handle.db.select({ id: companies.id }).from(companies);
    expect(left.map((company) => company.id)).toEqual([young?.companyId]);
    expect(await t.stored('demo_deleted')).toMatchObject([{ companyId: old?.companyId }]);
  });

  it('refuses a body (INP-1)', async () => {
    const res = await call(
      { ...withToken, 'content-type': 'application/json' },
      { payload: '{"tables":"all"}' },
    );
    expect(res.statusCode).toBe(422);
    expect(await runs()).toEqual([]);
  });

  it('answers 409 while a run is going', async () => {
    await holdTheLock();
    const res = await call(withToken);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: 'JOB_RUNNING' } });
  });

  it(`allows ${jobCallsPerHour} calls an hour from one address (RATE-1)`, async () => {
    const from = (n: number) =>
      t.app.inject({
        method: 'POST',
        url: '/api/jobs/daily',
        remoteAddress: '10.77.1.1',
        headers: { authorization: `Bearer wrong-${n}` },
      });
    for (let n = 0; n < jobCallsPerHour; n += 1) expect((await from(n)).statusCode).toBe(404);
    expect((await from(jobCallsPerHour)).statusCode).toBe(429);
  });

  it('emails the operator when a step fails, and answers which', async () => {
    const noKey = await createIdentityApp({ storageDir, jobs: { jobsToken, opsAlertEmail } });
    try {
      const res = await noKey.app.inject({
        method: 'POST',
        url: '/api/jobs/daily',
        headers: withToken,
      });
      expect(res.statusCode).toBe(200);
      const body = res.json<{ outcome: string; steps: unknown[] }>();
      expect(body.outcome).toBe('failed');
      expect(body.steps[0]).toEqual({
        step: 'database-backup',
        ok: false,
        count: 0,
        error: 'BACKUP_KEY_MISSING',
      });
      expect(noKey.mailer.sent).toHaveLength(1);
      expect(noKey.mailer.sent[0]).toMatchObject({
        to: opsAlertEmail,
        subject: 'ERP System: the daily job failed',
      });
    } finally {
      await noKey.close();
    }
  });

  it('is shut to everyone while JOBS_TOKEN isn’t set', async () => {
    const shut = await createIdentityApp({ storageDir });
    try {
      for (const authorization of ['Bearer ', `Bearer ${jobsToken}`, 'Bearer undefined']) {
        const res = await shut.app.inject({
          method: 'POST',
          url: '/api/jobs/daily',
          headers: { authorization },
        });
        expect(res.statusCode).toBe(404);
      }
      expect(await handle.db.select().from(jobRuns).where(eq(jobRuns.name, 'daily'))).toEqual([]);
    } finally {
      await shut.close();
    }
  });
});
