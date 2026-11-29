// Tokens (SPEC-identity §5). Links in emails carry 32 random bytes; the database keeps only their
// SHA-256 hash, so a copy of the database can't be used to follow anyone's link (AUTH-6, AUTH-7).
// A token this random needs no salt or slow hash: there's nothing to guess.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export function hashLinkToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A fresh token for a link, and the hash to store. */
export function newLinkToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashLinkToken(token) };
}

const sign = (key: Buffer, issuedAt: string) =>
  createHmac('sha256', key).update(`signup-form:${issuedAt}`).digest('base64url');

/** The time the sign-up form was handed out, signed so it can't be backdated (bot check, §6). */
export function issueFormToken(key: Buffer, now: number): string {
  const issuedAt = String(now);
  return `${issuedAt}.${sign(key, issuedAt)}`;
}

/** How many milliseconds ago the form was handed out, or undefined if the token isn't genuine. */
export function formTokenAge(key: Buffer, token: string, now: number): number | undefined {
  const parts = token.split('.');
  if (parts.length !== 2) return undefined;
  const [issuedAt = '', signature = ''] = parts;
  if (!/^\d{1,15}$/.test(issuedAt)) return undefined;
  const expected = Buffer.from(sign(key, issuedAt));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;
  const age = now - Number(issuedAt);
  return age >= 0 ? age : undefined;
}
