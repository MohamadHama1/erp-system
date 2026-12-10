// Starting 2FA setup and making backup codes (SPEC-identity §8, "T20: design"). Better Auth's own
// endpoints for both ask for the password again, so these write the row its 2FA plugin reads, the
// way the plugin would: the key encrypted with the auth secret, the codes with their own key. The
// plugin still checks every code, including the first one that turns 2FA on.
import { randomBytes, randomUUID } from 'node:crypto';
import { symmetricEncrypt } from 'better-auth/crypto';
import { eq } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { twoFactors, users } from '../../db/schema/index.ts';
import { generateBackupCodes, type BackupCodeCipher } from './backup-codes.ts';
import { base32Encode } from './base32.ts';

export const totpIssuer = 'ERP System';

/** The `otpauth://` URI an authenticator app reads from the QR code (Key URI Format). */
export function totpUri(secret: string, email: string): string {
  const issuer = encodeURIComponent(totpIssuer);
  return (
    `otpauth://totp/${issuer}:${encodeURIComponent(email)}` +
    `?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`
  );
}

export interface TwoFactorSetup {
  /** A new key for someone whose 2FA isn't on, replacing one they didn't confirm. */
  start(user: {
    id: string;
    email: string;
  }): Promise<{ status: 'started'; secret: string; uri: string } | { status: 'already-on' }>;
  /** A new set of backup codes, replacing the old set. The plain codes are only ever returned here. */
  replaceBackupCodes(userId: string): Promise<string[]>;
}

export function createTwoFactorSetup(
  db: Database,
  authSecret: string,
  cipher: BackupCodeCipher,
): TwoFactorSetup {
  return {
    async start(user) {
      // 160 random bits, as RFC 4226 recommends. Better Auth reads the `base32:` form as bytes.
      const secret = base32Encode(randomBytes(20));
      const row = {
        secret: await symmetricEncrypt({ key: authSecret, data: `base32:${secret}` }),
        backupCodes: await cipher.encrypt('[]'), // the codes come once the first code is right
        verified: false,
        failedVerificationCount: 0,
        lockedUntil: null,
      };
      const started = await db.transaction(async (tx) => {
        // The row exists from here on, locked to this request: an upsert takes the lock even when
        // it changes nothing, so two setups at once wait their turn instead of deadlocking.
        await tx
          .insert(twoFactors)
          .values({ id: randomUUID(), userId: user.id, ...row })
          .onDuplicateKeyUpdate({ set: { userId: user.id } });
        const [existing] = await tx
          .select({ id: twoFactors.id, verified: twoFactors.verified })
          .from(twoFactors)
          .where(eq(twoFactors.userId, user.id))
          .for('update');
        if (existing === undefined) throw new Error('the 2FA row is missing');
        // The plugin turns 2FA on for the person before it marks the key confirmed, so either one
        // means a first code was right: the key stays.
        const [person] = await tx
          .select({ twoFactorEnabled: users.twoFactorEnabled })
          .from(users)
          .where(eq(users.id, user.id));
        if (existing.verified || person?.twoFactorEnabled === true) return false;
        await tx.update(twoFactors).set(row).where(eq(twoFactors.id, existing.id));
        return true;
      });
      if (!started) return { status: 'already-on' };
      return { status: 'started', secret, uri: totpUri(secret, user.email) };
    },

    async replaceBackupCodes(userId) {
      const codes = generateBackupCodes();
      const stored = await cipher.encrypt(JSON.stringify(codes));
      const [result] = await db
        .update(twoFactors)
        .set({ backupCodes: stored })
        .where(eq(twoFactors.userId, userId));
      if (result.affectedRows !== 1) throw new Error('no 2FA row to give backup codes to');
      return codes;
    },
  };
}
