// Backup codes (SPEC-identity §8, T20). Better Auth's 2FA plugin can only store them plain or
// encrypted, because it decrypts the list to compare, so they're encrypted with a key of their own
// (the AUTH-4 exception in security_Rules.md). Each code works once: the plugin removes it.
import { createCipheriv, createDecipheriv, randomBytes, randomInt } from 'node:crypto';

export const backupCodeCount = 10;

const codeAlphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
const codeLength = 10;

/** 10 codes of 10 lowercase letters and digits (about 52 bits each), shown as `abcde-12345`. */
export function generateBackupCodes(): string[] {
  const codes = new Set<string>();
  while (codes.size < backupCodeCount) {
    let raw = '';
    for (let i = 0; i < codeLength; i += 1)
      raw += codeAlphabet.charAt(randomInt(codeAlphabet.length));
    codes.add(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return [...codes];
}

/**
 * A typed code in the stored form: no case, spaces or dash needed. Anything that can't be a code is
 * left as it was typed, so it doesn't match and counts as a wrong code.
 */
export function normalizeBackupCode(typed: string): string {
  const compact = typed.replace(/[\s-]/g, '').toLowerCase();
  if (!/^[a-z0-9]{10}$/.test(compact)) return typed.trim();
  return `${compact.slice(0, 5)}-${compact.slice(5)}`;
}

/** The plugin's `storeBackupCodes` option: it hands us the list as JSON, and asks for it back. */
export interface BackupCodeCipher {
  encrypt(json: string): Promise<string>;
  decrypt(stored: string): Promise<string>;
}

const version = 'v1.';
const ivLength = 12;
const tagLength = 16;

/** AES-256-GCM with a random IV each time, stored as `v1.<base64url(iv | ciphertext | tag)>`. */
export function createBackupCodeCipher(key: Buffer): BackupCodeCipher {
  if (key.length !== 32) throw new Error('the backup-code key must be 32 bytes');
  return {
    encrypt(json) {
      const iv = randomBytes(ivLength);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
      const sealed = Buffer.concat([iv, body, cipher.getAuthTag()]);
      return Promise.resolve(version + sealed.toString('base64url'));
    },
    decrypt(stored) {
      if (!stored.startsWith(version)) {
        return Promise.reject(new Error('unknown backup-code format'));
      }
      const sealed = Buffer.from(stored.slice(version.length), 'base64url');
      if (sealed.length < ivLength + tagLength) {
        return Promise.reject(new Error('backup codes are too short'));
      }
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, ivLength));
        decipher.setAuthTag(sealed.subarray(sealed.length - tagLength));
        const body = sealed.subarray(ivLength, sealed.length - tagLength);
        return Promise.resolve(
          Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8'),
        );
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error('decryption failed'));
      }
    },
  };
}
