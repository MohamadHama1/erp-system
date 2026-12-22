// The backup file's format (SPEC-privacy §9, §14): compressed, encrypted, and refused when
// anything about it changed.
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BackupUnreadable,
  backupKeyBytes,
  readBackupFile,
  verifyBackup,
  writeBackupFile,
} from './backup-file.ts';

let dir: string;
const key = randomBytes(32);
const lines = Array.from({ length: 2_000 }, (_, i) => `{"r":[${i},"Vera Holm ${i}"]}\n`);

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'erp-backup-file-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function written(name = 'b.enc'): Promise<string> {
  const path = join(dir, name);
  await writeBackupFile(path, Readable.from(lines), key);
  return path;
}

// About 50 ms each on their own. Beside the whole suite, every line waits for one of Node's few file
// and compression threads, which can take seconds.
describe('the backup file (DB-4)', { timeout: 30_000 }, () => {
  it('reads back exactly what was written, smaller than the text', async () => {
    const path = await written();
    await verifyBackup(path, key);
    expect(await text(await readBackupFile(path, key))).toBe(lines.join(''));
    expect((await readFile(path)).length).toBeLessThan(lines.join('').length / 4);
  });

  it('holds no plain text', async () => {
    const bytes = await readFile(await written());
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('ERPB');
    expect(bytes.includes(Buffer.from('Vera Holm'))).toBe(false);
  });

  it('leaves only the finished file', async () => {
    await written();
    expect(await readdir(dir)).toEqual(['b.enc']);
  });

  it('refuses another key', async () => {
    const path = await written();
    await expect(verifyBackup(path, randomBytes(32))).rejects.toBeInstanceOf(BackupUnreadable);
  });

  it.each([
    ['a byte of the text', (bytes: Buffer) => bytes.length >> 1],
    ['the format byte', () => 4],
    ['a byte of the IV', () => 8],
    ['the last byte of the tag', (bytes: Buffer) => bytes.length - 1],
  ])('refuses a file with %s changed', async (_, where) => {
    const path = await written();
    const bytes = await readFile(path);
    const at = where(bytes);
    bytes[at] = (bytes[at] ?? 0) ^ 1;
    await writeFile(path, bytes);
    await expect(verifyBackup(path, key)).rejects.toBeInstanceOf(BackupUnreadable);
  });

  it('refuses a file cut short, and one that is not a backup', async () => {
    const path = await written();
    const bytes = await readFile(path);
    await writeFile(path, bytes.subarray(0, bytes.length - 100));
    await expect(verifyBackup(path, key)).rejects.toBeInstanceOf(BackupUnreadable);
    await writeFile(
      path,
      Buffer.from('-- MariaDB dump 10.19\nCREATE TABLE `users` (`id` varchar(36));\n'),
    );
    await expect(verifyBackup(path, key)).rejects.toThrow('not a backup');
    await writeFile(path, Buffer.alloc(10));
    await expect(verifyBackup(path, key)).rejects.toThrow('too short');
  });

  it('errors while reading a file changed after it was checked', async () => {
    const path = await written();
    const bytes = await readFile(path);
    bytes[bytes.length >> 1] = (bytes[bytes.length >> 1] ?? 0) ^ 1;
    await writeFile(path, bytes);
    await expect(text(await readBackupFile(path, key))).rejects.toThrow();
  });

  it('removes the unfinished part when writing fails', async () => {
    const failing = Readable.from(
      (function* () {
        yield 'first line\n';
        throw new Error('the database went away');
      })(),
    );
    await expect(writeBackupFile(join(dir, 'x.enc'), failing, key)).rejects.toThrow('went away');
    expect(await readdir(dir)).toEqual([]);
  });

  it('takes BACKUP_KEY as 32 bytes in base64', () => {
    expect(backupKeyBytes(key.toString('base64')).equals(key)).toBe(true);
    expect(() => backupKeyBytes(randomBytes(16).toString('base64'))).toThrow('32 bytes');
  });
});
