// The daily job's retention steps (SPEC-privacy §10, DB-5, LOG-4): each deletes only what is past
// its time, says how many went, and leaves everything a minute younger alone.
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { or } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testAppLogin } from '../../../tests/setup/db.ts';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../tests/setup/identity-app.ts';
import { deleteBatchSize, deleteOldRows, retryOnClash } from '../db/batches.ts';
import { createDatabase, type DatabaseHandle } from '../db/client.ts';
import {
  companies,
  companyProfiles,
  invitations,
  invoices,
  knownDevices,
  leaveRequests,
  loginThrottles,
  notifications,
  ownerCountries,
  passwordResetTokens,
  quotes,
  rateLimitCounters,
  retiredWorkspaces,
  securityEvents,
  sessions,
  signupRequests,
  verifications,
} from '../db/schema/index.ts';
import { orphanGraceMs, retentionSteps } from './retention.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const now = new Date('2026-12-21T02:00:00.000Z');
const ago = (ms: number) => new Date(now.getTime() - ms);
const hash = () => randomUUID().replaceAll('-', '').padEnd(64, '0');

let t: IdentityApp;
let handle: DatabaseHandle;
let storageDir: string;
let companyId: string;
let person: Person;

beforeAll(async () => {
  storageDir = await mkdtemp(join(tmpdir(), 'erp-retention-'));
  handle = createDatabase(testAppLogin());
  t = await createIdentityApp({ storageDir });
});
beforeEach(async () => {
  await t.reset();
  await rm(join(storageDir, 'uploads'), { recursive: true, force: true });
  companyId = await t.addCompany('nordvik-lund', 'Nordvik & Lund AB');
  person = await t.addPerson('Astrid Nordvik', 'astrid@nordvik-lund.example', {
    twoFactor: false,
  });
  await t.addMember(companyId, person.id, 'owner');
});
afterAll(async () => {
  await t.close();
  await handle.close();
  await rm(storageDir, { recursive: true, force: true });
});

/** A live row someone is using: its table, key column and key. */
type InUse = [table: string, column: string, key: string];

/**
 * Runs the named step of the daily job's list, at `now`. With `inUse`, someone else's transaction
 * holds that live row meanwhile, as a sign-in does its own: the step mustn't wait for it.
 */
async function step(name: string, inUse?: InUse): Promise<number> {
  const found = retentionSteps({ db: t.db, storageDir }).find((s) => s.name === name);
  if (found === undefined) throw new Error(`no step ${name}`);
  if (inUse === undefined) return found.run(now);
  const someone = await handle.exactConnection();
  try {
    await someone.query('START TRANSACTION');
    await someone.query('SELECT 1 FROM ?? WHERE ?? = ? FOR UPDATE', inUse);
    const running = found.run(now);
    const waited = Symbol('waited');
    const first = await Promise.race([running, setTimeout(3_000, waited)]);
    await someone.query('ROLLBACK');
    await running;
    if (first === waited) throw new Error(`${name} waited for a live row in ${inUse[0]}`);
    return running;
  } finally {
    await someone.end();
  }
}

describe('deleteOldRows', () => {
  it('goes on until every old row is gone, a batch at a time', async () => {
    const counter = (bucket: string, expiresAt: Date) => ({
      bucket,
      windowStart: ago(2 * hour),
      hits: 1,
      expiresAt,
    });
    const old = Array.from({ length: 2 * deleteBatchSize + 5 }, (_, i) =>
      counter(`old:${i}`, ago(hour)),
    );
    await t.db
      .insert(rateLimitCounters)
      .values([...old, counter('live', new Date(now.getTime() + hour))]);
    expect(await step('rate-limit-counters')).toBe(old.length);
    expect((await t.db.select().from(rateLimitCounters)).map((row) => row.bucket)).toEqual([
      'live',
    ]);
  });

  it('refuses to run without a condition, which would empty the table', async () => {
    await expect(deleteOldRows(t.db, companies, [companies.id], or())).rejects.toThrow(
      'needs a condition',
    );
    expect(await t.db.select().from(companies)).toHaveLength(1);
  });
});

describe('retryOnClash', () => {
  // As Drizzle throws it: the database's error inside its own.
  const clash = (code: string) =>
    new Error('Failed query', { cause: Object.assign(new Error('x'), { code }) });

  it.each(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT', 'ER_CHECKREAD'])(
    'runs a batch again after %s, three times at most',
    async (code) => {
      let runs = 0;
      const failing = (times: number) => () => {
        runs += 1;
        return runs <= times ? Promise.reject(clash(code)) : Promise.resolve('done');
      };
      expect(await retryOnClash(failing(2))).toBe('done');
      expect(runs).toBe(3);
      runs = 0;
      await expect(retryOnClash(failing(9))).rejects.toThrow('Failed query');
      expect(runs).toBe(3);
    },
  );

  it('doesn’t repeat any other error', async () => {
    let runs = 0;
    const failing = () => {
      runs += 1;
      return Promise.reject(clash('ER_NO_SUCH_TABLE'));
    };
    await expect(retryOnClash(failing)).rejects.toThrow('Failed query');
    expect(runs).toBe(1);
  });
});

describe('the steps', () => {
  it('run in the order SPEC-privacy §10 lists them, the old backups last', () => {
    expect(retentionSteps({ db: t.db, storageDir }).map((s) => s.name)).toEqual([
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
  });

  it('security log: events over 90 days old, by the database clock (LOG-4)', async () => {
    const event = (ageMs: number) => ({
      id: randomUUID(),
      createdAt: new Date(Date.now() - ageMs),
      event: 'role_changed',
      outcome: 'succeeded' as const,
      ip: '192.0.2.1',
      userAgent: 'test',
      requestId: 'request-1',
      method: 'POST',
      path: '/api/test',
      details: {},
    });
    const kept = event(90 * day - hour);
    await t.db.insert(securityEvents).values([event(90 * day + hour), kept, event(400 * day)]);
    expect(await step('security-log', ['security_events', 'id', kept.id])).toBe(2);
    expect((await t.db.select().from(securityEvents)).map((row) => row.id)).toEqual([kept.id]);
  });

  it('sessions past their end', async () => {
    const session = (expiresAt: Date) => ({
      id: randomUUID(),
      token: hash(),
      userId: person.id,
      companyId,
      expiresAt,
      lastSeenAt: ago(day),
      createdAt: ago(day),
      updatedAt: ago(day),
    });
    const live = session(new Date(now.getTime() + minute));
    await t.db.insert(sessions).values([session(ago(minute)), live]);
    expect(await step('sessions', ['sessions', 'id', live.id])).toBe(1);
    expect((await t.db.select().from(sessions)).map((row) => row.id)).toEqual([live.id]);
  });

  it('sign-in steps past their 10 minutes', async () => {
    const verification = (expiresAt: Date) => ({
      id: randomUUID(),
      identifier: `two-factor:${randomUUID()}`,
      value: 'opaque',
      expiresAt,
      createdAt: ago(hour),
      updatedAt: ago(hour),
    });
    const live = verification(new Date(now.getTime() + minute));
    await t.db.insert(verifications).values([verification(ago(minute)), live]);
    expect(await step('sign-in-steps', ['verifications', 'id', live.id])).toBe(1);
    expect((await t.db.select().from(verifications)).map((row) => row.id)).toEqual([live.id]);
  });

  it('sign-up requests whose link ran out', async () => {
    const request = (expiresAt: Date) => ({
      id: randomUUID(),
      email: `${randomUUID()}@example.com`,
      tokenHash: hash(),
      companyName: 'Fjällbo Bygg AB',
      slug: `fjallbo-${randomUUID().slice(0, 8)}`,
      country: 'SE' as const,
      ownerName: 'Erik Fjäll',
      passwordHash: 'not-a-real-hash',
      language: 'sv' as const,
      expiresAt,
      createdAt: ago(day),
    });
    const live = request(new Date(now.getTime() + minute));
    await t.db.insert(signupRequests).values([request(ago(minute)), live]);
    expect(await step('sign-up-requests', ['signup_requests', 'id', live.id])).toBe(1);
    expect((await t.db.select().from(signupRequests)).map((row) => row.id)).toEqual([live.id]);
  });

  it('reset links that ran out', async () => {
    const link = (expiresAt: Date) => ({
      id: randomUUID(),
      userId: person.id,
      tokenHash: hash(),
      expiresAt,
      createdAt: ago(hour),
    });
    const live = link(new Date(now.getTime() + minute));
    await t.db.insert(passwordResetTokens).values([link(ago(minute)), live]);
    expect(await step('reset-links', ['password_reset_tokens', 'id', live.id])).toBe(1);
    expect((await t.db.select().from(passwordResetTokens)).map((row) => row.id)).toEqual([live.id]);
  });

  it('invitations used, withdrawn or run out more than 30 days ago', async () => {
    const invitation = (
      label: string,
      at: { expiresAt: Date; acceptedAt?: Date; revokedAt?: Date },
    ) => ({
      id: randomUUID(),
      companyId,
      email: `${label}@example.com`,
      role: 'employee' as const,
      tokenHash: hash(),
      invitedBy: person.id,
      language: 'en' as const,
      createdAt: ago(40 * day),
      acceptedAt: at.acceptedAt ?? null,
      revokedAt: at.revokedAt ?? null,
      expiresAt: at.expiresAt,
    });
    const soon = new Date(now.getTime() + day);
    const rows = [
      invitation('used-long-ago', { expiresAt: soon, acceptedAt: ago(30 * day + minute) }),
      invitation('withdrawn-long-ago', { expiresAt: soon, revokedAt: ago(30 * day + minute) }),
      invitation('ran-out-long-ago', { expiresAt: ago(30 * day + minute) }),
      invitation('used-lately', { expiresAt: soon, acceptedAt: ago(30 * day - minute) }),
      invitation('withdrawn-lately', { expiresAt: soon, revokedAt: ago(30 * day - minute) }),
      invitation('ran-out-lately', { expiresAt: ago(30 * day - minute) }),
      invitation('open', { expiresAt: soon }),
    ];
    await t.db.insert(invitations).values(rows);
    expect(await step('invitations', ['invitations', 'id', rows.at(-1)?.id ?? ''])).toBe(3);
    const left = (await t.db.select().from(invitations)).map((row) => row.email.split('@')[0]);
    expect(left.sort()).toEqual(['open', 'ran-out-lately', 'used-lately', 'withdrawn-lately']);
  });

  it('sign-in throttles a day after the last failure, once no wait is running', async () => {
    const throttle = (key: string, lastFailureAt: Date, blockedUntil: Date | null) => ({
      key,
      failures: 3,
      lastFailureAt,
      blockedUntil,
    });
    await t.db
      .insert(loginThrottles)
      .values([
        throttle('old', ago(day + minute), null),
        throttle('old-wait-over', ago(day + minute), ago(minute)),
        throttle('old-still-waiting', ago(day + minute), new Date(now.getTime() + hour)),
        throttle('recent', ago(day - minute), null),
      ]);
    expect(await step('sign-in-throttles', ['login_throttles', 'key', 'recent'])).toBe(2);
    const left = (await t.db.select().from(loginThrottles)).map((row) => row.key);
    expect(left.sort()).toEqual(['old-still-waiting', 'recent']);
  });

  it('an Owner’s devices and countries unused for 400 days', async () => {
    const seen = (lastSeenAt: Date) => ({
      userId: person.id,
      createdAt: ago(500 * day),
      lastSeenAt,
    });
    const device = (lastSeenAt: Date) => ({
      id: randomUUID(),
      tokenHash: hash(),
      ...seen(lastSeenAt),
    });
    const country = (code: string, lastSeenAt: Date) => ({
      id: randomUUID(),
      country: code,
      ...seen(lastSeenAt),
    });
    const keptDevice = device(ago(400 * day - minute));
    await t.db.insert(knownDevices).values([device(ago(400 * day + minute)), keptDevice]);
    await t.db
      .insert(ownerCountries)
      .values([country('SE', ago(400 * day + minute)), country('DE', ago(400 * day - minute))]);
    expect(await step('devices-and-countries', ['known_devices', 'id', keptDevice.id])).toBe(2);
    expect((await t.db.select().from(knownDevices)).map((row) => row.id)).toEqual([keptDevice.id]);
    expect((await t.db.select().from(ownerCountries)).map((row) => row.country)).toEqual(['DE']);
  });

  it('rate-limit counters whose window has ended', async () => {
    await t.db.insert(rateLimitCounters).values([
      { bucket: 'all:old', windowStart: ago(hour), hits: 4, expiresAt: ago(minute) },
      {
        bucket: 'all:live',
        windowStart: ago(minute),
        hits: 1,
        expiresAt: new Date(now.getTime() + minute),
      },
    ]);
    expect(await step('rate-limit-counters', ['rate_limit_counters', 'bucket', 'all:live'])).toBe(
      1,
    );
    expect((await t.db.select().from(rateLimitCounters)).map((row) => row.bucket)).toEqual([
      'all:live',
    ]);
  });

  it('notifications 90 days after their last update', async () => {
    const notification = (updatedAt: Date) => ({
      id: randomUUID(),
      companyId,
      userId: person.id,
      type: 'member.joined' as const,
      subjectKind: 'member' as const,
      subjectId: randomUUID(),
      actorUserId: null,
      count: 1,
      params: { role: 'employee' },
      createdAt: updatedAt,
      updatedAt,
      readAt: null,
    });
    const kept = notification(ago(90 * day - minute));
    await t.db.insert(notifications).values([notification(ago(90 * day + minute)), kept]);
    expect(await step('notifications', ['notifications', 'id', kept.id])).toBe(1);
    expect((await t.db.select().from(notifications)).map((row) => row.id)).toEqual([kept.id]);
  });

  it('leave on its own day, two years after its leave year, whatever its status', async () => {
    const leave = (status: 'approved' | 'rejected', deleteOn: `${number}-${number}-${number}`) => ({
      id: randomUUID(),
      companyId,
      userId: person.id,
      // Never opened: the job has no use for the key.
      type: 'v1:sealed',
      firstDay: '2024-11-04' as const,
      firstPart: 'morning' as const,
      lastDay: '2024-11-08' as const,
      lastPart: 'afternoon' as const,
      status,
      deleteOn,
      createdAt: ago(700 * day),
      updatedAt: ago(700 * day),
    });
    const kept = leave('approved', '2026-12-22');
    await t.db
      .insert(leaveRequests)
      .values([leave('approved', '2026-12-21'), leave('rejected', '2026-04-01'), kept]);
    expect(await step('leave', ['leave_requests', 'id', kept.id])).toBe(2);
    expect((await t.db.select().from(leaveRequests)).map((row) => row.id)).toEqual([kept.id]);
  });

  it('a deleted company’s address, once it is free again', async () => {
    await t.db.insert(retiredWorkspaces).values([
      { slugSkeleton: 'free-now', freeFrom: now },
      { slugSkeleton: 'free-soon', freeFrom: new Date(now.getTime() + minute) },
    ]);
    expect(
      await step('reserved-addresses', ['retired_workspaces', 'slug_skeleton', 'free-soon']),
    ).toBe(1);
    expect((await t.db.select().from(retiredWorkspaces)).map((row) => row.slugSkeleton)).toEqual([
      'free-soon',
    ]);
  });
});

describe('uploads nothing points to', () => {
  const root = () => join(storageDir, 'uploads', 'company');

  async function file(path: string, age: number): Promise<void> {
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, 'image bytes');
    const at = ago(age);
    await utimes(path, at, at);
  }

  it('go a day after they were written; the logo in use, and anything else, stays', async () => {
    const logo = `${randomUUID()}.png`;
    await t.db.insert(companyProfiles).values({
      id: randomUUID(),
      companyId,
      paymentTermsDays: 30,
      quoteNumbering: 'Q-{YYYY}-{NNNN}',
      invoiceNumbering: '{YYYY}-{NNNN}',
      smallBusinessExempt: false,
      fSkatt: true,
      directors: [],
      logoFile: logo,
      createdAt: now,
      updatedAt: now,
    });
    const folder = join(root(), companyId);
    const replaced = `${randomUUID()}.jpg`;
    const saving = `${randomUUID()}.png`;
    await file(join(folder, logo), 300 * day);
    await file(join(folder, replaced), orphanGraceMs + minute);
    await file(join(folder, saving), orphanGraceMs - minute);
    // A company deleted since: its last file goes, then its folder.
    const gone = randomUUID();
    await file(join(root(), gone, `${randomUUID()}.png`), 2 * day);
    // Not the uploads layout: never touched.
    await file(join(root(), 'notes', 'readme.txt'), 2 * day);
    await file(join(root(), 'stray.png'), 2 * day);

    expect(await step('orphan-uploads')).toBe(2);
    expect((await readdir(folder)).sort()).toEqual([logo, saving].sort());
    expect((await readdir(root())).sort()).toEqual([companyId, 'notes', 'stray.png'].sort());
    expect(await readdir(join(root(), 'notes'))).toEqual(['readme.txt']);
  });

  it('go for the PDFs of quotes and invoices too, once their document is deleted (T44)', async () => {
    const folder = join(storageDir, 'uploads', 'sales', companyId);
    const [ofQuote, ofInvoice, expired, saving] = Array.from(
      { length: 4 },
      () => `${randomUUID()}.enc`,
    ) as [string, string, string, string];
    const document = (pdfFile: string, keepUntil: string) => ({
      id: randomUUID(),
      companyId,
      datedOn: '2026-01-02',
      language: 'sv' as const,
      number: pdfFile.slice(0, 8),
      pdfFile,
      keepUntil,
      createdAt: now,
      updatedAt: now,
    });
    await t.db.insert(quotes).values([
      { ...document(ofQuote, '2099-12-31'), status: 'sent' as const },
      { ...document(expired, '2020-12-31'), status: 'sent' as const },
    ]);
    await t.db
      .insert(invoices)
      .values({ ...document(ofInvoice, '2099-12-31'), paymentTermsDays: 30 });
    for (const name of [ofQuote, ofInvoice, expired]) await file(join(folder, name), 300 * day);
    await file(join(folder, saving), orphanGraceMs - minute);

    // Every file there has a row, or is too new to know.
    expect(await step('orphan-uploads')).toBe(0);
    // The night a document's time is over, its PDF goes with it.
    expect(await step('quotes-and-invoices')).toBe(1);
    expect(await step('orphan-uploads')).toBe(1);
    expect((await readdir(folder)).sort()).toEqual([ofQuote, ofInvoice, saving].sort());
  });

  it('a company’s empty folder stays while the company exists', async () => {
    await mkdir(join(root(), companyId), { recursive: true });
    expect(await step('orphan-uploads')).toBe(0);
    expect(await readdir(root())).toEqual([companyId]);
  });

  it('there being no uploads at all is fine', async () => {
    expect(await step('orphan-uploads')).toBe(0);
  });
});
