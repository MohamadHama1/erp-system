// The backup file (SPEC-privacy §9, DB-4): the dump's lines, compressed with zlib's gzip, then
// encrypted with AES-256-GCM and BACKUP_KEY, a key of its own.
//
//   "ERPB" | format 1 | 12-byte IV | ciphertext | 16-byte tag
//
// The first 17 bytes are the additional authenticated data, so a changed header fails like a
// changed byte anywhere else. A file is written under `.part` and renamed once complete, so a
// stopped run never leaves a file that looks finished. Reading checks the tag over the whole file
// before anything is handed on (verifyBackup), because GCM only knows at the end.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, rename, rm, stat } from 'node:fs/promises';
import { Transform, Writable, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

const magic = Buffer.from('ERPB', 'ascii');
const formatVersion = 1;
const ivLength = 12;
const tagLength = 16;
const headerLength = magic.length + 1 + ivLength;

export class BackupUnreadable extends Error {
  constructor(reason: string, options?: ErrorOptions) {
    super(`backup unreadable: ${reason}`, options);
    this.name = 'BackupUnreadable';
  }
}

/** BACKUP_KEY: 32 bytes in base64. */
export function backupKeyBytes(backupKey: string): Buffer {
  const key = Buffer.from(backupKey, 'base64');
  if (key.length !== 32) throw new Error('BACKUP_KEY must be 32 bytes');
  return key;
}

/** Compresses and encrypts `source` into `path`. Nothing is at `path` until it's complete. */
export async function writeBackupFile(
  path: string,
  source: Readable | AsyncIterable<string | Buffer>,
  key: Buffer,
): Promise<{ bytes: number }> {
  const iv = randomBytes(ivLength);
  const header = Buffer.concat([magic, Buffer.from([formatVersion]), iv]);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(header);
  let started = false;
  const seal = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      if (!started) {
        started = true;
        this.push(header);
      }
      done(null, cipher.update(chunk));
    },
    flush(done) {
      if (!started) this.push(header);
      this.push(cipher.final());
      done(null, cipher.getAuthTag());
    },
  });
  const part = `${path}.part`;
  try {
    await pipeline(source, createGzip(), seal, createWriteStream(part, { mode: 0o600 }));
    await rename(part, path);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
  return { bytes: (await stat(path)).size };
}

async function headerAndTag(
  path: string,
): Promise<{ iv: Buffer; header: Buffer; tag: Buffer; size: number }> {
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    if (size < headerLength + tagLength) throw new BackupUnreadable('too short');
    const header = Buffer.alloc(headerLength);
    await file.read(header, 0, headerLength, 0);
    if (!header.subarray(0, magic.length).equals(magic)) throw new BackupUnreadable('not a backup');
    if (header[magic.length] !== formatVersion) throw new BackupUnreadable('unknown format');
    const tag = Buffer.alloc(tagLength);
    await file.read(tag, 0, tagLength, size - tagLength);
    return { iv: header.subarray(magic.length + 1), header, tag, size };
  } finally {
    await file.close();
  }
}

function decrypting(path: string, key: Buffer, parts: Awaited<ReturnType<typeof headerAndTag>>) {
  const decipher = createDecipheriv('aes-256-gcm', key, parts.iv);
  decipher.setAAD(parts.header);
  decipher.setAuthTag(parts.tag);
  const body = createReadStream(path, { start: headerLength, end: parts.size - tagLength - 1 });
  return { body, decipher };
}

/**
 * Checks the whole file against its tag with `key`, decrypting into nothing. Throws BackupUnreadable
 * for a changed, cut or foreign file, or the wrong key.
 */
export async function verifyBackup(path: string, key: Buffer): Promise<void> {
  const parts = await headerAndTag(path);
  const { body, decipher } = decrypting(path, key, parts);
  const discard = new Writable({ write: (_chunk, _encoding, done) => done() });
  try {
    await pipeline(body, decipher, discard);
  } catch (error) {
    throw new BackupUnreadable('changed, or encrypted with another key', { cause: error });
  }
}

/**
 * The backup's plain text, as a stream. Call verifyBackup first: GCM finds a change only at the
 * end, so the stream errors there, after earlier bytes were handed on.
 */
export async function readBackupFile(path: string, key: Buffer): Promise<Readable> {
  const parts = await headerAndTag(path);
  const { body, decipher } = decrypting(path, key, parts);
  const gunzip = createGunzip();
  body.on('error', (error) => gunzip.destroy(error));
  decipher.on('error', (error) =>
    gunzip.destroy(new BackupUnreadable('changed while reading', { cause: error })),
  );
  return body.pipe(decipher).pipe(gunzip);
}
