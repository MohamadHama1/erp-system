// Keys derived from COOKIE_SECRET, one per use, so no two features share a key and the root
// secret is never used directly. HMAC-SHA256 as a simple key-derivation function.
import { createHmac } from 'node:crypto';

export type KeyPurpose =
  | 'auth'
  | 'backup-codes'
  | 'cookie-signing'
  | 'login-throttle'
  | 'rate-limit-bucket'
  | 'signup-form';

export function deriveKey(rootSecret: string, purpose: KeyPurpose): Buffer {
  return createHmac('sha256', rootSecret).update(`erp-system:${purpose}:v1`).digest();
}

/** A keyed hash, so values like IP addresses can be counted without being stored (GDPR Art. 25). */
export function keyedHash(key: Buffer, value: string): string {
  return createHmac('sha256', key).update(value).digest('hex').slice(0, 32);
}
