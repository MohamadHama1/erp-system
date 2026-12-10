// A TOTP generator for tests (RFC 6238: HMAC-SHA1, 6 digits, 30 seconds), written apart from Better
// Auth's, so the tests show that a code an authenticator app would compute from our key is accepted.
import { createHmac } from 'node:crypto';
import { base32Decode } from '../../src/server/modules/identity/base32.ts';

/** The code an authenticator app shows for a base32 key at `atMs`. */
export function totpCode(base32Secret: string, atMs: number = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(atMs / 30_000)));
  const mac = createHmac('sha1', base32Decode(base32Secret)).update(counter).digest();
  const offset = (mac.at(-1) ?? 0) & 15;
  const value = mac.readUInt32BE(offset) & 0x7fffffff;
  return (value % 1_000_000).toString().padStart(6, '0');
}

/** The key from an `otpauth://` URI, as an app reads it from the QR code. */
export function secretFromUri(uri: string): string {
  const secret = new URL(uri).searchParams.get('secret');
  if (secret === null) throw new Error('no secret in the otpauth URI');
  return secret;
}
