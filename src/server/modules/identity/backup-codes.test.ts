// Backup codes and their encryption (SPEC-identity §8, T20; the AUTH-4 exception), the base32 key
// for authenticator apps, and the test TOTP generator the database and browser tests rely on.
import { describe, expect, it } from 'vitest';
import { totpCode } from '../../../../tests/setup/totp.ts';
import { deriveKey } from '../../security/keys.ts';
import {
  backupCodeCount,
  createBackupCodeCipher,
  generateBackupCodes,
  normalizeBackupCode,
} from './backup-codes.ts';
import { base32Decode, base32Encode } from './base32.ts';

const key = deriveKey('a-root-secret-for-tests-only-0123456789', 'backup-codes');

describe('base32 (RFC 4648)', () => {
  it.each([
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ])('encodes %j as %j, without padding, and back', (text, encoded) => {
    expect(base32Encode(Buffer.from(text))).toBe(encoded);
    expect(Buffer.from(base32Decode(encoded)).toString()).toBe(text);
  });

  it('decodes lowercase and grouped input the way people type it', () => {
    expect(Buffer.from(base32Decode('mzxw 6ytb oi')).toString()).toBe('foobar');
  });

  it('refuses characters outside the alphabet', () => {
    expect(() => base32Decode('MZXW1')).toThrow();
  });
});

describe('the test TOTP generator (RFC 6238, appendix B)', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));

  it.each([
    [59, '287082'],
    [1_111_111_109, '081804'],
    [1_111_111_111, '050471'],
    [1_234_567_890, '005924'],
    [2_000_000_000, '279037'],
  ])('gives the published code at %i seconds', (seconds, code) => {
    expect(totpCode(secret, seconds * 1000)).toBe(code);
  });
});

describe('backup codes', () => {
  it('makes 10 different codes of 10 lowercase letters and digits, shown as abcde-12345', () => {
    const codes = generateBackupCodes();
    expect(codes).toHaveLength(backupCodeCount);
    expect(new Set(codes).size).toBe(backupCodeCount);
    for (const code of codes) expect(code).toMatch(/^[a-z0-9]{5}-[a-z0-9]{5}$/);
  });

  it('never makes the same set twice', () => {
    expect(generateBackupCodes()).not.toEqual(generateBackupCodes());
  });

  it.each([
    ['abcde-12345', 'abcde-12345'],
    ['ABCDE-12345', 'abcde-12345'],
    ['abcde12345', 'abcde-12345'],
    ['  abcde 12345 ', 'abcde-12345'],
    ['ab cde-123 45', 'abcde-12345'],
  ])('reads %j as %j', (typed, code) => {
    expect(normalizeBackupCode(typed)).toBe(code);
  });

  it('leaves anything that can’t be a code as it was typed, so it simply doesn’t match', () => {
    expect(normalizeBackupCode('abc')).toBe('abc');
    expect(normalizeBackupCode('abcde-1234!')).toBe('abcde-1234!');
  });
});

describe('the backup-code cipher (AES-256-GCM)', () => {
  const cipher = createBackupCodeCipher(key);
  const list = JSON.stringify(['abcde-12345', 'fghij-67890']);

  it('gives back what it was given', async () => {
    expect(await cipher.decrypt(await cipher.encrypt(list))).toBe(list);
  });

  it('stores no code in plain text, and never the same text twice', async () => {
    const first = await cipher.encrypt(list);
    const second = await cipher.encrypt(list);
    expect(first).not.toContain('abcde');
    expect(first).toMatch(/^v1\.[\w-]+$/);
    expect(first).not.toBe(second);
  });

  it('refuses a changed text', async () => {
    const sealed = Buffer.from((await cipher.encrypt(list)).slice(3), 'base64url');
    sealed.writeUInt8(sealed.readUInt8(20) ^ 1, 20); // one bit of the ciphertext
    await expect(cipher.decrypt(`v1.${sealed.toString('base64url')}`)).rejects.toThrow();
  });

  it('refuses text from another key', async () => {
    const other = createBackupCodeCipher(
      deriveKey('another-root-secret-0123456789abc', 'backup-codes'),
    );
    await expect(other.decrypt(await cipher.encrypt(list))).rejects.toThrow();
  });

  it('refuses text in an unknown format', async () => {
    await expect(cipher.decrypt('v2.abc')).rejects.toThrow();
    await expect(cipher.decrypt('["abcde-12345"]')).rejects.toThrow();
  });
});
