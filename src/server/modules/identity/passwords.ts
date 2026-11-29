// Passwords (SPEC-identity §6, AUTH-2, AUTH-3). Hashing is Argon2id through @node-rs/argon2. The
// policy is length, a breached-password list kept in the repo (no network calls, owner's decision
// 2026-11-29), and the person's own details.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hash, verify, type Algorithm } from '@node-rs/argon2';

/** OWASP's minimum for Argon2id: 19 MiB of memory, 2 iterations, 1 lane (AUTH-2). */
const hashOptions = {
  // Algorithm.Argon2id. It's a const enum, which this project's TypeScript settings can't import.
  algorithm: 2 as Algorithm,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

export function hashPassword(password: string): Promise<string> {
  return hash(password, hashOptions);
}

/** False for a wrong password, and for a stored value that isn't a valid hash. Never throws. */
export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
  try {
    return await verify(storedHash, password);
  } catch {
    return false;
  }
}

/** data/ at the project root, from src/server/modules/identity and from dist/server/modules/identity. */
export const breachedPasswordsFile = fileURLToPath(
  new URL('../../../../data/breached-passwords.txt', import.meta.url),
);

let breached: ReadonlySet<string> | undefined;

/** Reads the list once. The app calls it at startup, so a missing file stops it there. */
export function loadBreachedPasswords(): ReadonlySet<string> {
  breached ??= new Set(
    readFileSync(breachedPasswordsFile, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.toLowerCase())
      .filter(Boolean),
  );
  return breached;
}

export type PasswordProblem = 'too-short' | 'too-long' | 'breached' | 'personal';

/** Details a password mustn't be built from: the person's, the company's and the workspace's. */
export interface PasswordContext {
  readonly email?: string;
  readonly name?: string;
  readonly companyName?: string;
  readonly workspace?: string;
}

/** Letters and digits only, lowercased: "Nordvik-Lund" and "nordvik lund" both become "nordviklund". */
const compact = (text: string) => text.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, '');

/** The words worth checking for: at least 4 letters or digits, so names like "Al" don't count. */
function contextWords(context: PasswordContext): string[] {
  const words = [
    ...(context.name ?? '').split(/[^\p{L}\p{N}]+/u),
    ...(context.companyName ?? '').split(/[^\p{L}\p{N}]+/u),
    compact((context.email ?? '').split('@')[0] ?? ''),
    compact(context.workspace ?? ''),
  ];
  return words.map(compact).filter((word) => word.length >= 4);
}

/**
 * Why a new password isn't allowed, or undefined when it is. At least 12 and at most 128
 * characters, counted as characters rather than bytes. Not on the breached list, also once the
 * digits and symbols at its end are removed. Not built from the person's details.
 */
export function checkPassword(
  password: string,
  context: PasswordContext = {},
): PasswordProblem | undefined {
  const length = [...password].length;
  if (length < 12) return 'too-short';
  if (length > 128) return 'too-long';

  const list = loadBreachedPasswords();
  const lowered = password.toLowerCase();
  // Everything after the last letter, in any alphabet: digits, symbols, spaces.
  const withoutEnding = lowered.replace(/[^\p{L}]+$/u, '');
  if (list.has(lowered) || list.has(withoutEnding)) return 'breached';

  const compacted = compact(password);
  if (contextWords(context).some((word) => compacted.includes(word))) return 'personal';
  return undefined;
}
