// The nightly backup and the restore (SPEC-privacy §9, §16, DB-4): a backup of the seeded test
// database, restored into an emptied one, gives back every table's rows exactly, and the receipts of
// the expenses with them (SPEC-finance §16).
import { randomBytes, randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import type mysql from 'mysql2/promise';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  dropAllTables,
  testAppLogin,
  testMigrateLogin,
  truncateAllTables,
} from '../../../tests/setup/db.ts';
import { connectExactly, createDatabase, type DatabaseHandle } from '../db/client.ts';
import { runMigrations } from '../db/migrations.ts';
import {
  companies,
  companyProfiles,
  expenses,
  invoiceLines,
  invoices,
  jobRuns,
  knownDevices,
  leaveAdjustments,
  leaveRequests,
  memberships,
  notifications,
  retiredWorkspaces,
  securityEvents,
  sessions,
  staffProfiles,
  users,
} from '../db/schema/index.ts';
import { createReceipts } from '../modules/finance/receipts.ts';
import { fillDemoCompany } from '../modules/demo/fill.ts';
import { seedDemoExpenses } from '../modules/finance/seed.ts';
import { companyTransaction } from '../modules/identity/company-record.ts';
import { createDemos } from '../modules/identity/demo.ts';
import { contactsInCompany } from '../modules/identity/members.ts';
import { forCompany } from '../modules/identity/scope.ts';
import { seedDemoCompanies } from '../modules/identity/seed.ts';
import { createFieldCipher } from '../security/field-crypto.ts';
import { BackupUnreadable, writeBackupFile } from './backup-file.ts';
import {
  backUpDatabase,
  deleteOldBackups,
  schemaVersion,
  snapshotUploads,
  tableNames,
  tablesLeftOut,
} from './backup.ts';
import { restoreBackup, RestoreRefused } from './restore.ts';

const now = new Date('2026-12-21T02:00:00.000Z');
const key = randomBytes(32);
let handle: DatabaseHandle;
let storageDir: string;

beforeAll(() => {
  handle = createDatabase(testAppLogin());
});
beforeEach(async () => {
  await truncateAllTables(testMigrateLogin());
  storageDir = await mkdtemp(join(tmpdir(), 'erp-backups-'));
});
afterEach(async () => {
  await rm(storageDir, { recursive: true, force: true });
});
afterAll(async () => {
  // A test that emptied the schema leaves it rebuilt, whatever happened.
  await runMigrations(testMigrateLogin());
  await truncateAllTables(testMigrateLogin());
  await handle.close();
});

/** The demo companies, plus rows in the other tables with awkward values. */
async function seed(): Promise<void> {
  const { db } = handle;
  await seedDemoCompanies(db, now);
  const [company] = await db.select().from(companies).limit(1);
  const [user] = await db.select().from(users).limit(1);
  if (company === undefined || user === undefined) throw new Error('no demo data');
  await db.insert(notifications).values({
    id: randomUUID(),
    companyId: company.id,
    userId: user.id,
    type: 'member.joined',
    subjectKind: 'member',
    subjectId: user.id,
    actorUserId: null,
    params: { name: 'ليلى «Lisa» O’Brien 👋 ", \\ \n' },
    createdAt: now,
    updatedAt: now,
    readAt: null,
  });
  await db.insert(securityEvents).values({
    id: randomUUID(),
    createdAt: new Date('2026-12-20T23:59:59.987Z'),
    event: 'login_succeeded',
    outcome: 'succeeded',
    companyId: company.id,
    userId: user.id,
    ip: '203.0.113.7',
    userAgent: 'Mozilla/5.0',
    requestId: randomUUID(),
    method: 'POST',
    path: '/api/auth/sign-in',
    details: {},
  });
  await db.insert(companyProfiles).values({
    id: randomUUID(),
    companyId: company.id,
    paymentTermsDays: 30,
    quoteNumbering: 'Q-{YYYY}-{NNNN}',
    invoiceNumbering: '{YYYY}-{NNNN}',
    smallBusinessExempt: false,
    fSkatt: true,
    directors: [],
    municipalDays: ['peace-festival', 'assumption-day'],
    taxNumber: 'v1:already-encrypted-with-DATA_KEY',
    createdAt: now,
    updatedAt: now,
  });
  // The first column that holds a day and no time (T34): one before 1970, one on a clock change.
  const members = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(eq(memberships.companyId, company.id))
    .limit(2);
  await db.insert(staffProfiles).values(
    members.map(({ userId }, index) => ({
      id: randomUUID(),
      companyId: company.id,
      userId,
      phone: '+46 70 174 06 05',
      startDate: index === 0 ? '1969-12-31' : '2026-03-29',
      leaveHalfDays: 51,
      managerUserId: null,
      createdAt: now,
      updatedAt: now,
    })),
  );
  const [person] = members;
  if (person === undefined) throw new Error('the seed has no members');
  await db.insert(leaveRequests).values({
    id: randomUUID(),
    companyId: company.id,
    userId: person.userId,
    type: 'v1:already-encrypted-with-DATA_KEY',
    firstDay: '2026-03-29',
    firstPart: 'morning',
    lastDay: '2026-10-25',
    lastPart: 'morning',
    comment: 'v1:already-encrypted-with-DATA_KEY',
    decisionNote: null,
    status: 'approved',
    decidedBy: null,
    decidedAt: now,
    deleteOn: '2029-04-01',
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(leaveAdjustments).values({
    id: randomUUID(),
    companyId: company.id,
    userId: person.userId,
    yearStart: '2026-04-01',
    halfDays: -3,
    updatedAt: now,
  });
  // An issued invoice (T43): the database takes no more lines for one, so its lines have to come back
  // before it does.
  const invoiceId = randomUUID();
  await db.insert(invoices).values({
    id: invoiceId,
    companyId: company.id,
    datedOn: '2026-12-21',
    supplyFrom: '2026-12-01',
    supplyTo: '2026-12-18',
    paymentTermsDays: 30,
    language: 'sv',
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(invoiceLines).values({
    id: randomUUID(),
    companyId: company.id,
    invoiceId,
    position: 0,
    description: 'Räksmörgås ليلى 👋',
    quantity: 7500,
    unit: 'hour',
    unitPrice: -5000,
    vatRate: 'standard',
    basisPoints: 2500,
    net: -37_500,
  });
  await db
    .update(invoices)
    .set({
      number: 'F-2026-0001',
      dueOn: '2027-01-20',
      seller: 'v1:already-encrypted-with-DATA_KEY',
      buyerName: 'Kafé Måsen',
      buyerAddress: { street: null, street2: null, postalCode: null, city: null, country: 'SE' },
      notes: ['Dröjsmålsränta enligt räntelagen.'],
      smallBusinessExempt: false,
      vatPerRate: [{ basisPoints: 2500, net: -37_500, vat: -9375 }],
      net: -37_500,
      vat: -9375,
      total: -46_875,
      keepUntil: '2034-12-31',
      updatedAt: now,
    })
    .where(eq(invoices.id, invoiceId));
  // It was paid, and cancelled by another one (T45). The cancellation's ID comes first, so it comes
  // back before the invoice it points to.
  await db.update(invoices).set({ paidOn: '2027-01-04' }).where(eq(invoices.id, invoiceId));
  const [issued] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (issued === undefined) throw new Error('the seed has no invoice');
  const cancellationId = '00000000-0000-4000-8000-000000000001';
  await db.insert(invoices).values({
    ...issued,
    id: cancellationId,
    kind: 'cancellation',
    number: null,
    keepUntil: null,
    cancelsInvoiceId: invoiceId,
    cancelsNumber: 'F-2026-0001',
    cancelsDatedOn: '2026-12-21',
    paidOn: null,
    repaidOn: '2027-01-08',
  });
  await db.insert(invoiceLines).values({
    id: randomUUID(),
    companyId: company.id,
    invoiceId: cancellationId,
    position: 0,
    description: 'Räksmörgås ليلى 👋',
    quantity: 7500,
    unit: 'hour',
    unitPrice: 5000,
    vatRate: 'standard',
    basisPoints: 2500,
    net: 37_500,
  });
  await db
    .update(invoices)
    .set({ number: 'F-2026-0002', keepUntil: '2035-12-31' })
    .where(eq(invoices.id, cancellationId));
  await db.insert(jobRuns).values({
    id: randomUUID(),
    name: 'daily',
    startedAt: now,
    finishedAt: null,
    outcome: 'running',
    steps: [{ step: 'backup', ok: true, count: 3 }],
  });
  await db.insert(retiredWorkspaces).values({ slugSkeleton: 'o1d-co', freeFrom: now });
  await db.insert(sessions).values({
    id: randomUUID(),
    token: randomBytes(16).toString('hex'),
    userId: user.id,
    companyId: company.id,
    expiresAt: now,
    lastSeenAt: now,
    createdAt: now,
    updatedAt: now,
  });
}

/** Every backed-up table's rows, exactly as stored, in primary key order. */
async function everyRow(): Promise<Record<string, unknown[]>> {
  const connection = await connectExactly(testAppLogin());
  try {
    const result: Record<string, unknown[]> = {};
    for (const table of await tableNames(connection)) {
      const [rows] = await connection.query<mysql.RowDataPacket[]>('SELECT * FROM ?? ORDER BY 1', [
        table,
      ]);
      result[table] = rows;
    }
    return result;
  } finally {
    await connection.end();
  }
}

async function backUp(): Promise<string> {
  const connection = await handle.exactConnection();
  try {
    return (await backUpDatabase({ connection, key, storageDir, now })).file;
  } finally {
    await connection.end();
  }
}

async function rowsIn(table: string): Promise<number> {
  const connection = await connectExactly(testAppLogin());
  try {
    const [rows] = await connection.query<mysql.RowDataPacket[]>('SELECT COUNT(*) AS n FROM ??', [
      table,
    ]);
    return Number(rows[0]?.n);
  } finally {
    await connection.end();
  }
}

/** Writes a backup file by hand, encrypted with the right key, to test what restore refuses. */
async function handMade(lines: unknown[]): Promise<string> {
  const file = join(storageDir, 'hand-made.jsonl.gz.enc');
  await writeBackupFile(file, Readable.from(lines.map((line) => `${JSON.stringify(line)}\n`)), key);
  return file;
}

const header = (schema = schemaVersion()) => ({
  backup: 'erp-system',
  format: 1,
  schema,
  createdAt: now.toISOString(),
  tables: ['retired_workspaces'],
});

describe('the database backup (§9, DB-4)', () => {
  // Rebuilds the database from every migration, so it takes longer with each new one: 5 s at T34.
  it(
    'restores into an empty database exactly, every table and value',
    { timeout: 30_000 },
    async () => {
      await seed();
      const before = await everyRow();
      expect(Object.values(before).filter((rows) => rows.length > 0).length).toBeGreaterThan(6);
      const file = await backUp();
      expect(file).toBe(join(storageDir, 'backups', 'db', '2026-12-21.jsonl.gz.enc'));

      await dropAllTables(testMigrateLogin());
      try {
        const result = await restoreBackup({ file, key, login: testMigrateLogin() });
        expect(result.schema).toBe(schemaVersion());
        expect(await everyRow()).toEqual(before);
      } finally {
        await runMigrations(testMigrateLogin());
      }
    },
  );

  it('leaves out demo companies, with their people and files', { timeout: 60_000 }, async () => {
    const { db } = handle;
    await seed();
    const ordinary = await everyRow();
    // The awkward rows of `seed` don't stand in the way: a demo with everything in it.
    const demo = await createDemos(db).open('SE', now);
    if (demo === undefined) throw new Error('no demo');
    const cipher = createFieldCipher(randomBytes(32).toString('base64'));
    const receipts = createReceipts({ cipher, storageDir });
    await fillDemoCompany({ cipher, receipts, transaction: companyTransaction(db) }, demo, now);
    await db.insert(knownDevices).values({
      id: randomUUID(),
      userId: demo.ownerId,
      tokenHash: 'a'.repeat(64),
      lastSeenAt: now,
      createdAt: now,
    });
    await db.insert(securityEvents).values({
      id: randomUUID(),
      createdAt: now,
      event: 'demo_started',
      outcome: 'succeeded',
      companyId: demo.companyId,
      userId: demo.ownerId,
      ip: '203.0.113.7',
      userAgent: 'Mozilla/5.0',
      requestId: randomUUID(),
      method: 'POST',
      path: '/api/demo',
      details: {},
    });
    const everything = await everyRow();
    const grown = Object.keys(everything).filter(
      (table) => everything[table]?.length !== ordinary[table]?.length,
    );
    expect(grown.length).toBeGreaterThan(18);
    expect(await readdir(join(storageDir, 'uploads', 'finance'))).toEqual([demo.companyId]);

    const file = await backUp();
    await truncateAllTables(testMigrateLogin());
    await restoreBackup({ file, key, login: testMigrateLogin() });
    // Who started a demo and from where stays for 90 days, as every security event does (LOG-4).
    expect(await everyRow()).toEqual({ ...ordinary, security_events: everything.security_events });
  });

  it('leaves out sessions and other short-lived secrets, so everyone signs in again', async () => {
    await seed();
    expect(await rowsIn('sessions')).toBe(1);
    const file = await backUp();
    await truncateAllTables(testMigrateLogin());
    await restoreBackup({ file, key, login: testMigrateLogin() });
    expect(await rowsIn('sessions')).toBe(0);
    expect(await rowsIn('users')).toBeGreaterThan(0);
    expect([...tablesLeftOut]).toEqual(
      expect.arrayContaining(['sessions', 'verifications', 'password_reset_tokens']),
    );
  });

  it('holds nothing readable without the key, and only its owner may read it', async () => {
    await seed();
    const bytes = await readFile(await backUp());
    expect(bytes.includes(Buffer.from('ليلى'))).toBe(false);
    expect(bytes.includes(Buffer.from('erp-system'))).toBe(false);
    if (process.platform !== 'win32') {
      expect((await stat(join(storageDir, 'backups', 'db'))).mode & 0o077).toBe(0);
    }
  });

  it('refuses a database that already holds data, and changes nothing', async () => {
    await seed();
    const file = await backUp();
    const before = await everyRow();
    await expect(restoreBackup({ file, key, login: testMigrateLogin() })).rejects.toThrow(
      new RestoreRefused('the database already holds data'),
    );
    expect(await everyRow()).toEqual(before);
  });

  it('counts a left-out table as data too', async () => {
    await seed();
    const file = await backUp();
    await truncateAllTables(testMigrateLogin());
    const connection = await connectExactly(testMigrateLogin());
    try {
      await connection.query(
        'INSERT INTO login_throttles (`key`, failures, last_failure_at) VALUES (?, 1, ?)',
        ['k'.repeat(64), '2026-12-21 01:00:00'],
      );
    } finally {
      await connection.end();
    }
    await expect(restoreBackup({ file, key, login: testMigrateLogin() })).rejects.toThrow(
      new RestoreRefused('the database already holds data'),
    );
    expect(await rowsIn('users')).toBe(0);
  });

  it('refuses a changed file before touching the database', async () => {
    await seed();
    const file = await backUp();
    await truncateAllTables(testMigrateLogin());
    const bytes = await readFile(file);
    bytes[bytes.length >> 1] = (bytes[bytes.length >> 1] ?? 0) ^ 1;
    await writeFile(file, bytes);
    await expect(restoreBackup({ file, key, login: testMigrateLogin() })).rejects.toBeInstanceOf(
      BackupUnreadable,
    );
    await expect(
      restoreBackup({ file: await backUp(), key: randomBytes(32), login: testMigrateLogin() }),
    ).rejects.toBeInstanceOf(BackupUnreadable);
    expect(await rowsIn('users')).toBe(0);
  });

  it('checks the whole file before it even connects', { timeout: 20_000 }, async () => {
    // Only the last byte, part of the tag, is wrong, and the file is too long to be read in one
    // go: the header alone reads fine. Nothing listens on port 1, so a restore that connected
    // first would fail with the connection's error instead.
    const rows = Array.from({ length: 20_000 }, () => ({ r: [randomUUID()] }));
    const file = await handMade([header(), { table: 'users', columns: ['id'] }, ...rows]);
    const bytes = await readFile(file);
    bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 1;
    await writeFile(file, bytes);
    const nowhere = { ...testMigrateLogin(), host: '127.0.0.1', port: 1 };
    await expect(restoreBackup({ file, key, login: nowhere })).rejects.toBeInstanceOf(
      BackupUnreadable,
    );
  });

  it('refuses a backup made with another schema', async () => {
    const file = await handMade([header('0011_privacy'), { end: {} }]);
    await expect(restoreBackup({ file, key, login: testMigrateLogin() })).rejects.toThrow(
      `made with schema 0011_privacy, and this code has ${schemaVersion()}`,
    );
  });

  it.each([
    [
      'a table the schema lacks',
      [header(), { table: 'mysql_users', columns: ['x'] }, { r: [1] }, { end: { mysql_users: 1 } }],
    ],
    [
      'a column the table lacks',
      [
        header(),
        { table: 'retired_workspaces', columns: ['slug_skeleton', 'is_admin'] },
        { end: { retired_workspaces: 0 } },
      ],
    ],
    [
      'a count that differs from the rows',
      [
        header(),
        { table: 'retired_workspaces', columns: ['slug_skeleton', 'free_from'] },
        { r: ['o1d-co', '2026-12-21 02:00:00.000'] },
        { end: { retired_workspaces: 2 } },
      ],
    ],
    [
      'no end',
      [
        header(),
        { table: 'retired_workspaces', columns: ['slug_skeleton', 'free_from'] },
        { r: ['o1d-co', '2026-12-21 02:00:00.000'] },
      ],
    ],
  ])('refuses %s, and rolls every row back', async (_, lines) => {
    const file = await handMade(lines);
    await expect(restoreBackup({ file, key, login: testMigrateLogin() })).rejects.toBeInstanceOf(
      RestoreRefused,
    );
    expect(await rowsIn('retired_workspaces')).toBe(0);
  });
});

describe('the uploads snapshot and old backups (§9)', () => {
  it('links each upload into the day’s folder, so it outlives the original', async () => {
    const companyFolder = join(storageDir, 'uploads', 'company', randomUUID());
    await mkdir(companyFolder, { recursive: true });
    const logo = join(companyFolder, `${randomUUID()}.png`);
    await writeFile(logo, Buffer.from('a logo'));
    expect(await snapshotUploads(handle.db, storageDir, now)).toBe(1);

    const [copy] = await readdir(join(storageDir, 'backups', 'files', '2026-12-21'), {
      recursive: true,
      withFileTypes: true,
    }).then((entries) => entries.filter((entry) => entry.isFile()));
    if (copy === undefined) throw new Error('no copy');
    const copied = join(copy.parentPath, copy.name);
    expect((await stat(copied)).ino).toBe((await stat(logo)).ino);
    await rm(logo);
    expect(await readFile(copied, 'utf8')).toBe('a logo');
    // Again the same day: the folder is made afresh, without the deleted file.
    expect(await snapshotUploads(handle.db, storageDir, now)).toBe(0);
  });

  it('gives the expenses back with their receipts', { timeout: 30_000 }, async () => {
    const { db } = handle;
    await seedDemoCompanies(db, now);
    const cipher = createFieldCipher(randomBytes(32).toString('base64'));
    const receipts = createReceipts({ cipher, storageDir });
    const [company] = await db.select().from(companies).where(eq(companies.slug, 'nordvik-lund'));
    if (company === undefined) throw new Error('no demo data');
    const scope = forCompany(db, company.id);
    await seedDemoExpenses(
      scope,
      { contacts: (ids) => contactsInCompany(scope, db, ids), receipts },
      company.slug,
      now,
    );
    /** Every receipt as someone would open it, by expense. */
    const opened = async () => {
      const rows = await scope.select().from(expenses).orderBy(expenses.id);
      return Promise.all(
        rows.map(async (row) => [row.id, await receipts.open(company.id, row)] as const),
      );
    };
    const before = await opened();
    const types = new Set(before.map(([, receipt]) => receipt?.type));
    expect(types).toEqual(new Set(['jpeg', 'pdf', undefined])); // and one without

    const file = await backUp();
    const stored = before.filter(([, receipt]) => receipt).length;
    expect(await snapshotUploads(handle.db, storageDir, now)).toBe(stored);
    // Both are lost: the rows and the files.
    await truncateAllTables(testMigrateLogin());
    const uploads = join(storageDir, 'uploads');
    await rm(uploads, { recursive: true });
    await restoreBackup({ file, key, login: testMigrateLogin() });
    // The rows alone don't make up for a missing file.
    expect((await opened()).filter(([, receipt]) => receipt === undefined)).toHaveLength(stored);
    await cp(join(storageDir, 'backups', 'files', '2026-12-21'), uploads, { recursive: true });
    expect(await opened()).toEqual(before);
  });

  it('leaves out a demo company’s files', async () => {
    const demo = await createDemos(handle.db).open('DE', now);
    const ordinary = randomUUID();
    for (const company of [demo?.companyId ?? '', ordinary]) {
      const folder = join(storageDir, 'uploads', 'finance', company);
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, `${randomUUID()}.enc`), 'a receipt');
    }
    expect(await snapshotUploads(handle.db, storageDir, now)).toBe(1);
    const copied = join(storageDir, 'backups', 'files', '2026-12-21', 'finance');
    expect(await readdir(copied)).toEqual([ordinary]);
  });

  it('copes with no uploads yet', async () => {
    expect(await snapshotUploads(handle.db, storageDir, now)).toBe(0);
  });

  it('deletes backups over 30 days old and parts left by a stopped run, nothing else', async () => {
    const db = join(storageDir, 'backups', 'db');
    const files = join(storageDir, 'backups', 'files');
    await mkdir(db, { recursive: true });
    for (const day of ['2026-11-20', '2026-11-21', '2026-12-21']) {
      await writeFile(join(db, `${day}.jsonl.gz.enc`), 'x');
      await mkdir(join(files, day), { recursive: true });
    }
    await writeFile(join(db, '2026-12-20.jsonl.gz.enc.part'), 'x');
    await writeFile(join(db, 'notes.txt'), 'kept');
    expect(await deleteOldBackups(storageDir, now)).toBe(3);
    expect((await readdir(db)).sort()).toEqual([
      '2026-11-21.jsonl.gz.enc',
      '2026-12-21.jsonl.gz.enc',
      'notes.txt',
    ]);
    expect((await readdir(files)).sort()).toEqual(['2026-11-21', '2026-12-21']);
  });
});
