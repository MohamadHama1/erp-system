// Test helper: gives a person 2FA as if they had set it up (SPEC-identity §8, T20), through the same
// code the setup route uses, then confirmed. Returns the key an authenticator app would hold and
// the backup codes. Tests that aren't about 2FA use it so their sessions get past the guard.
import { symmetricEncrypt } from 'better-auth/crypto';
import { eq } from 'drizzle-orm';
import type { AppConfig } from '../../src/server/config/env.ts';
import type { Database } from '../../src/server/db/client.ts';
import { twoFactors, users } from '../../src/server/db/schema/index.ts';
import { authSecret } from '../../src/server/modules/identity/auth.ts';
import { createBackupCodeCipher } from '../../src/server/modules/identity/backup-codes.ts';
import { createTwoFactorSetup } from '../../src/server/modules/identity/two-factor.ts';
import { deriveKey } from '../../src/server/security/keys.ts';

export interface GivenTwoFactor {
  secret: string;
  backupCodes: string[];
}

/**
 * `secret`, when given, is the base32 key to use instead of a random one: the browser tests give
 * every demo person the same key, so any test can work out the current code.
 */
export async function giveTwoFactor(
  db: Database,
  config: Pick<AppConfig, 'cookieSecret'>,
  user: { id: string; email: string },
  secret?: string,
): Promise<GivenTwoFactor> {
  const setup = createTwoFactorSetup(
    db,
    authSecret(config),
    createBackupCodeCipher(deriveKey(config.cookieSecret, 'backup-codes')),
  );
  const started = await setup.start(user);
  if (started.status !== 'started') throw new Error('this person already has 2FA');
  const key = secret ?? started.secret;
  const encrypted = await symmetricEncrypt({ key: authSecret(config), data: `base32:${key}` });
  await db
    .update(twoFactors)
    .set({ verified: true, secret: encrypted })
    .where(eq(twoFactors.userId, user.id));
  await db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, user.id));
  return { secret: key, backupCodes: await setup.replaceBackupCodes(user.id) };
}
