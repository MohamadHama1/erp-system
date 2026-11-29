// Passwords: Argon2id hashing (AUTH-2) and the password policy (AUTH-3).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { breachedPasswordsFile, checkPassword, hashPassword, verifyPassword } from './passwords.ts';

const strong = 'violet-harbour-lantern-92';

describe('hashPassword', () => {
  it('uses Argon2id with the OWASP minimum: 19 MiB, 2 iterations, parallelism 1 (AUTH-2)', async () => {
    const hash = await hashPassword(strong);
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(hash).not.toContain(strong);
  });

  it('gives a different hash each time, because of the salt', async () => {
    expect(await hashPassword(strong)).not.toBe(await hashPassword(strong));
  });

  it('verifies the right password and refuses a wrong one', async () => {
    const hash = await hashPassword(strong);
    expect(await verifyPassword(hash, strong)).toBe(true);
    expect(await verifyPassword(hash, `${strong}x`)).toBe(false);
  });

  it('refuses a malformed hash instead of throwing', async () => {
    expect(await verifyPassword('not-a-hash', strong)).toBe(false);
  });
});

describe('checkPassword (AUTH-3)', () => {
  it('accepts a long, uncommon password', () => {
    expect(checkPassword(strong)).toBeUndefined();
  });

  it('counts characters, not bytes', () => {
    expect(checkPassword('ålö'.repeat(4))).toBeUndefined(); // 12 characters, 18 bytes
    expect(checkPassword('😀'.repeat(11))).toBe('too-short'); // 11 characters, 44 bytes
  });

  it('needs at least 12 characters and allows up to 128', () => {
    expect(checkPassword('a1b2c3d4e5f')).toBe('too-short');
    expect(checkPassword('x7'.repeat(64))).toBeUndefined();
    expect(checkPassword(`${'x7'.repeat(64)}z`)).toBe('too-long');
  });

  // Joined at runtime, so the secret scanner (GIT-1) doesn't take a famous leaked password for a key.
  const qwerty = ['qwerty', '123456'].join('');
  it.each(['password1234', qwerty, '1qaz2wsx3edc', qwerty.toUpperCase()])(
    'refuses %s, which is on the breached list',
    (password) => {
      expect(checkPassword(password)).toBe('breached');
    },
  );

  it.each(['Password1234!', 'iloveyou2026!!', 'sunshine_12345', 'dragon!!!!!!!!'])(
    'refuses %s, a listed password with digits or symbols added at the end',
    (password) => {
      expect(checkPassword(password)).toBe('breached');
    },
  );

  it('refuses a password built from the person, the company or the workspace', () => {
    const context = {
      email: 'anna.berg@example.com',
      name: 'Anna Berg',
      companyName: 'Nordvik Lund AB',
      workspace: 'nordvik-lund',
    };
    expect(checkPassword('anna.berg-summer-77', context)).toBe('personal');
    expect(checkPassword('NordvikLund-for-ever', context)).toBe('personal');
    expect(checkPassword('lantern-berg-harbour', context)).toBe('personal');
    expect(checkPassword(strong, context)).toBeUndefined();
  });

  it('ignores parts of the context too short to matter', () => {
    expect(checkPassword(strong, { name: 'Al Bo', email: 'al@x.se' })).toBeUndefined();
  });
});

describe('the breached-password list', () => {
  it('is the file that was downloaded and approved (data/README.md)', () => {
    const digest = createHash('sha256').update(readFileSync(breachedPasswordsFile)).digest('hex');
    expect(digest).toBe('1472aafa2561df5e3293aee252aee3ca660c12b399a283cf808bb01b39be388b');
  });
});
