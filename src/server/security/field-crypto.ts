// Encrypted fields (DB-3, SPEC-company §9.2): sensitive values are encrypted in the app before they
// reach the database, with DATA_KEY, a key of their own. AES-256-GCM with a random IV per value.
// The company's ID and the column's name are the additional authenticated data, so a value copied
// into another company's row, or into another column, fails to decrypt instead of being read
// there. A table with many rows per company adds the row's ID, so two rows' values can't be swapped
// either (SPEC-customers §8, T32). Values start with the key's version, so the key can be rotated
// later.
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

export interface FieldCipher {
  encrypt(value: string, where: FieldContext): string;
  /** Throws if the value was changed, belongs elsewhere, or was sealed with another key. */
  decrypt(stored: string, where: FieldContext): string;
}

const version = 'v1:';
const ivLength = 12;
const tagLength = 16;

const additionalData = (where: FieldContext) =>
  Buffer.from(
    ['erp-system:field', where.companyId, where.column, where.rowId]
      .filter((part) => part !== undefined)
      .join(':'),
    'utf8',
  );

/** A cipher for DATA_KEY: 32 bytes in base64. */
export function createFieldCipher(dataKey: string): FieldCipher {
  const key = Buffer.from(dataKey, 'base64');
  if (key.length !== 32) throw new Error('DATA_KEY must be 32 bytes');
  return {
    encrypt(value, where) {
      const iv = randomBytes(ivLength);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(additionalData(where));
      const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return version + Buffer.concat([iv, body, cipher.getAuthTag()]).toString('base64url');
    },
    decrypt(stored, where) {
      if (!stored.startsWith(version)) throw new Error('unknown encrypted field format');
      const sealed = Buffer.from(stored.slice(version.length), 'base64url');
      if (sealed.length < ivLength + tagLength) throw new Error('encrypted field is too short');
      const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, ivLength));
      decipher.setAAD(additionalData(where));
      decipher.setAuthTag(sealed.subarray(sealed.length - tagLength));
      const body = sealed.subarray(ivLength, sealed.length - tagLength);
      return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
    },
  };
}
