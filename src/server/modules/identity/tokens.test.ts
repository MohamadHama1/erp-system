// Tokens for email links (SPEC-identity §5, AUTH-6, AUTH-7) and the sign-up form timer (§6).
import { describe, expect, it } from 'vitest';
import { formTokenAge, hashLinkToken, issueFormToken, newLinkToken } from './tokens.ts';

describe('newLinkToken', () => {
  it('is 32 random bytes, sent as base64url, with only its SHA-256 hash kept', () => {
    const { token, hash } = newLinkToken();
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashLinkToken(token));
    expect(hash).not.toContain(token);
  });

  it('is different every time', () => {
    const tokens = new Set(Array.from({ length: 100 }, () => newLinkToken().token));
    expect(tokens.size).toBe(100);
  });
});

describe('form tokens', () => {
  const key = Buffer.alloc(32, 7);
  const issuedAt = Date.UTC(2026, 10, 29, 12);

  it('tell how long ago the form was handed out', () => {
    const token = issueFormToken(key, issuedAt);
    expect(formTokenAge(key, token, issuedAt + 4_000)).toBe(4_000);
  });

  it('are refused when changed, signed with another key, or from the future', () => {
    const token = issueFormToken(key, issuedAt);
    const [time, signature] = token.split('.');
    expect(formTokenAge(key, `${Number(time) - 60_000}.${signature}`, issuedAt)).toBeUndefined();
    expect(formTokenAge(Buffer.alloc(32, 8), token, issuedAt + 4_000)).toBeUndefined();
    expect(formTokenAge(key, token, issuedAt - 1)).toBeUndefined();
  });

  it.each(['', 'nonsense', '123.', '.abc', 'abc.def', '1.2.3'])('refuses %j', (token) => {
    expect(formTokenAge(key, token, issuedAt)).toBeUndefined();
  });
});
