// The daily job (SPEC-privacy §9–§11, T30): the backup first, then the overdue invoices (SPEC-sales §6,
// T45) and the retention steps. hPanel's
// cron starts it once a night through POST /api/jobs/daily (routes.ts).
//
// - One run at a time: a database lock (GET_LOCK) held on the job's own connection, so a second
//   call while one runs is turned away, whichever process gets it.
// - Every step runs even when an earlier one failed, and says how many rows or files it handled.
// - Every run is a row in `job_runs`, with each step's count or error code. A run left `running`
//   (a crash, or Hostinger's 120 seconds) is marked failed by the next one.
// - A failed step emails OPS_ALERT_EMAIL. So does a run that finds the last good one more than 26
//   hours old: a night was missed. Error codes and names only, never a message that could hold data.
import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type mysql from 'mysql2/promise';
import type { Database } from '../db/client.ts';
import { errorCode } from '../db/error-code.ts';
import { jobRuns, type JobStepResult } from '../db/schema/index.ts';
import { notifyOverdueInvoices } from '../modules/sales/overdue.ts';
import { backupKeyBytes } from './backup-file.ts';
import { backUpDatabase, snapshotUploads } from './backup.ts';
import { retentionSteps, type JobStep } from './retention.ts';

export const dailyJobName = 'daily';
const lockName = 'erp-system:daily-job';
/** A good run longer ago than this means a night was missed (§9). */
export const missedNightMs = 26 * 60 * 60_000;

export class JobAlreadyRunning extends Error {
  constructor() {
    super('the daily job is already running');
    this.name = 'JobAlreadyRunning';
  }
}

export interface DailyRun {
  readonly id: string;
  readonly outcome: 'succeeded' | 'failed';
  readonly steps: readonly JobStepResult[];
  /** When the last good run before this one ended, if it was more than 26 hours earlier. */
  readonly missedSince?: Date;
}

export interface OpsEmail {
  readonly subject: string;
  readonly text: string;
}

export interface DailyJobOptions {
  db: Database;
  /** A connection of the job's own: it holds the lock and reads the dump. */
  exactConnection: () => Promise<mysql.Connection>;
  storageDir: string;
  /** Without it the backup step fails, and the operator hears of it. */
  backupKey?: string;
  /** Deletes the demo companies whose time is over (SPEC-website §9.3), and says how many. */
  cleanUpDemos: (now: Date) => Promise<number>;
  /** Sends the operator's email (OPS_ALERT_EMAIL), or logs it where there is none. */
  alert: (email: OpsEmail) => Promise<void>;
  log: { error(details: object, message: string): void };
  now: () => Date;
}

/** What a failed step may say: its error's code, or its name. Never its message. */
export function failureCode(error: unknown): string {
  const code = errorCode(error);
  if (code !== undefined && /^[A-Z][A-Z0-9_]{0,63}$/.test(code)) return code;
  return error instanceof Error ? error.name.slice(0, 64) : 'unknown';
}

export function dailyJobEmail(run: DailyRun, startedAt: Date): OpsEmail {
  const failed = run.steps.filter((step) => !step.ok);
  const lines: string[] = [];
  if (failed.length > 0) {
    const list = failed.map((step) => `${step.step} (${step.error ?? 'unknown'})`).join(', ');
    lines.push(
      `The daily job of ${startedAt.toISOString()} failed in ${failed.length === 1 ? 'one step' : `${failed.length} steps`}: ${list}. The other steps ran.`,
    );
  }
  if (run.missedSince !== undefined) {
    lines.push(
      `The last good run before it ended at ${run.missedSince.toISOString()}, more than 26 hours earlier, so at least one night was missed. Check the cron job in hPanel.`,
    );
  }
  lines.push('The job_runs table has every run, with each step’s count or error code.');
  return {
    subject:
      failed.length > 0
        ? 'ERP System: the daily job failed'
        : 'ERP System: the daily job missed a night',
    text: lines.join('\n\n'),
  };
}

async function lastGoodRun(db: Database): Promise<Date | undefined> {
  const [last] = await db
    .select({ finishedAt: jobRuns.finishedAt })
    .from(jobRuns)
    .where(and(eq(jobRuns.name, dailyJobName), eq(jobRuns.outcome, 'succeeded')))
    .orderBy(desc(jobRuns.startedAt))
    .limit(1);
  return last?.finishedAt ?? undefined;
}

export async function runDailyJob(options: DailyJobOptions): Promise<DailyRun> {
  const { log } = options;
  const connection = await options.exactConnection();
  // It sits idle during the retention steps. If the database closes it then, the lock goes with it,
  // so say so: nothing else would.
  connection.on('error', (error: unknown) => {
    log.error({ error: failureCode(error) }, 'daily job: its database connection was lost');
  });
  try {
    const [locked] = await connection.query<mysql.RowDataPacket[]>('SELECT GET_LOCK(?, 0) AS got', [
      lockName,
    ]);
    if (Number(locked[0]?.got) !== 1) throw new JobAlreadyRunning();
    try {
      return await run(options, connection);
    } finally {
      // A lost connection has already let the lock go: the run's own outcome matters more.
      await connection.query('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => undefined);
    }
  } finally {
    await connection.end().catch(() => connection.destroy());
  }
}

async function run(options: DailyJobOptions, connection: mysql.Connection): Promise<DailyRun> {
  const { db, storageDir, log } = options;
  const startedAt = options.now();
  const lastGood = await lastGoodRun(db);
  const missedSince =
    lastGood !== undefined && startedAt.getTime() - lastGood.getTime() > missedNightMs
      ? lastGood
      : undefined;
  // Runs that never finished: the process stopped, or Hostinger cut the request off.
  await db
    .update(jobRuns)
    .set({ outcome: 'failed', finishedAt: startedAt })
    .where(and(eq(jobRuns.name, dailyJobName), eq(jobRuns.outcome, 'running')));
  const id = randomUUID();
  await db
    .insert(jobRuns)
    .values({ id, name: dailyJobName, startedAt, finishedAt: null, outcome: 'running', steps: [] });

  const steps: JobStep[] = [
    {
      name: 'database-backup',
      run: async (now) => {
        if (options.backupKey === undefined) {
          throw Object.assign(new Error('BACKUP_KEY is not set'), { code: 'BACKUP_KEY_MISSING' });
        }
        const key = backupKeyBytes(options.backupKey);
        return (await backUpDatabase({ connection, key, storageDir, now })).rows;
      },
    },
    { name: 'uploads-snapshot', run: (now) => snapshotUploads(db, storageDir, now) },
    { name: 'overdue-invoices', run: (now) => notifyOverdueInvoices(db, now) },
    // They have a job of their own, every 10 minutes. This one is for when that has stopped.
    { name: 'demo-companies', run: (now) => options.cleanUpDemos(now) },
    ...retentionSteps({ db, storageDir }),
  ];
  const results: JobStepResult[] = [];
  for (const step of steps) {
    try {
      results.push({ step: step.name, ok: true, count: await step.run(startedAt) });
    } catch (error) {
      const code = failureCode(error);
      results.push({ step: step.name, ok: false, count: 0, error: code });
      log.error({ step: step.name, error: code }, `daily job: ${step.name} failed (${code})`);
    }
  }

  const outcome = results.every((step) => step.ok) ? 'succeeded' : 'failed';
  await db
    .update(jobRuns)
    .set({ outcome, finishedAt: options.now(), steps: results })
    .where(eq(jobRuns.id, id));
  const result: DailyRun = { id, outcome, steps: results, ...(missedSince ? { missedSince } : {}) };
  if (outcome === 'failed' || missedSince !== undefined) {
    try {
      await options.alert(dailyJobEmail(result, startedAt));
    } catch (error) {
      log.error({ error: failureCode(error) }, 'daily job: the operator’s email was not sent');
    }
  }
  return result;
}
