// Encrypted fields (DB-3, SPEC-company §9.2): sensitive values are encrypted in the app before they
// reach the database, with DATA_KEY, a key of their own. AES-256-GCM with a random IV per value.
// The company's ID and the column's name are the additional authenticated data, so a value copied
// into another company's row, or into another column, fails to decrypt instead of being read
// there. A table with many rows per company adds the row's ID, so two rows' values can't be swapped
// either (SPEC-customers §8, T32). Values start with the key's version, so the key can be rotated
// later.
// Files on disk are sealed the same way (SPEC-sales §9, T44), each bound to its document. A file and a
// field never open as each other: what they're bound to starts differently.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** Where a value lives: it decrypts only there. */
export interface FieldContext {
  readonly companyId: string;
  readonly column: string;
  /**
   * The row's ID. Needed in any table that has more than one row per company. The company profile
   * has one, and its values were sealed without it.
   */
  readonly rowId?: string;
}

/** Whose file it is: it decrypts only for that document, or for the expense it's the receipt of. */
export interface FileContext {
  readonly companyId: string;
  readonly kind: 'quote' | 'invoice' | 'receipt';
  readonly documentId: string;
}

export interface FieldCipher {
  encrypt(value: string, where: FieldContext): string;
  /** Throws if the value was changed, belongs elsewhere, or was sealed with another key. */
  decrypt(stored: string, where: FieldContext): string;
  encryptFile(bytes: Buffer, whose: FileContext): Buffer;
  /** Throws as `decrypt` does. */
  decryptFile(stored: Buffer, whose: FileContext): Buffer;
}

const version = 'v1:';
/** The same for a file, in its first byte. */
const fileVersion = 1;
const ivLength = 12;
const tagLength = 16;

const additionalData = (where: FieldContext) =>
  Buffer.from(
    ['erp-system:field', where.companyId, where.column, where.rowId]
      .filter((part) => part !== undefined)
      .join(':'),
    'utf8',
  );

const fileData = ({ companyId, kind, documentId }: FileContext) =>
  Buffer.from(['erp-system:file', companyId, kind, documentId].join(':'), 'utf8');

/** A cipher for DATA_KEY: 32 bytes in base64. */
export function createFieldCipher(dataKey: string): FieldCipher {
  const key = Buffer.from(dataKey, 'base64');
  if (key.length !== 32) throw new Error('DATA_KEY must be 32 bytes');

  /** IV, body and tag. */
  function seal(plain: Buffer, boundTo: Buffer): Buffer {
    const iv = randomBytes(ivLength);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(boundTo);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([iv, body, cipher.getAuthTag()]);
  }

  function open(sealed: Buffer, boundTo: Buffer): Buffer {
    if (sealed.length < ivLength + tagLength) throw new Error('encrypted value is too short');
    const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, ivLength));
    decipher.setAAD(boundTo);
    decipher.setAuthTag(sealed.subarray(sealed.length - tagLength));
    const body = sealed.subarray(ivLength, sealed.length - tagLength);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  }

  return {
    encrypt: (value, where) =>
      version + seal(Buffer.from(value, 'utf8'), additionalData(where)).toString('base64url'),
    decrypt(stored, where) {
      if (!stored.startsWith(version)) throw new Error('unknown encrypted field format');
      const sealed = Buffer.from(stored.slice(version.length), 'base64url');
      return open(sealed, additionalData(where)).toString('utf8');
    },
    encryptFile: (bytes, whose) =>
      Buffer.concat([Buffer.from([fileVersion]), seal(bytes, fileData(whose))]),
    decryptFile(stored, whose) {
      if (stored[0] !== fileVersion) throw new Error('unknown encrypted file format');
      return open(stored.subarray(1), fileData(whose));
    },
  };
}
