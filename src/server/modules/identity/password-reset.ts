// Password reset (SPEC-identity §9, "T22: design and threat model"). A link carries 32 random bytes
// and works once, for 30 minutes; only its SHA-256 hash is stored, and a new request deletes the
// person's older links (AUTH-6). Setting the new password ends every session of the person, in
// every browser, and any sign-in waiting for its code (SES-2).
import { randomUUID } from 'node:crypto';
import { and, eq, gt, like, lt, or } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import {
  accounts,
  companies,
  memberships,
  passwordResetTokens,
  sessions,
  users,
  verifications,
} from '../../db/schema/index.ts';
import { checkPassword, hashPassword, type PasswordProblem } from './passwords.ts';
import { hashLinkToken, newLinkToken } from './tokens.ts';

/** How long a reset link works (AUTH-6). */
export const resetLinkLifetimeMs = 30 * 60_000;

/**
 * A new link for this person: their older links and every expired link are deleted. The person's
 * row is locked first, so two requests at the same moment leave one working link.
 */
export async function issueResetLink(db: Database, userId: string, now: Date): Promise<string> {
  const { token, hash } = newLinkToken();
  await db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
    await tx
      .delete(passwordResetTokens)
      .where(or(eq(passwordResetTokens.userId, userId), lt(passwordResetTokens.expiresAt, now)));
    await tx.insert(passwordResetTokens).values({
      id: randomUUID(),
      userId,
      tokenHash: hash,
      expiresAt: new Date(now.getTime() + resetLinkLifetimeMs),
      createdAt: now,
    });
  });
  return token;
}

interface FoundLink {
  id: string;
  userId: string;
  name: string;
  email: string;
}

/** The link this token belongs to, if it hasn't been used, replaced or expired. */
async function findLink(db: Database, token: string, now: Date): Promise<FoundLink | undefined> {
  const [found] = await db
    .select({
      id: passwordResetTokens.id,
      userId: users.id,
      name: users.name,
      email: users.email,
    })
    .from(passwordResetTokens)
    .innerJoin(users, eq(users.id, passwordResetTokens.userId))
    .where(
      and(
        eq(passwordResetTokens.tokenHash, hashLinkToken(token)),
        gt(passwordResetTokens.expiresAt, now),
      ),
    )
    .limit(1);
  return found;
}

/** Whose password the link changes, or undefined if the link doesn't work. */
export async function lookUpResetLink(
  db: Database,
  token: string,
  now: Date,
): Promise<{ email: string } | undefined> {
  const found = await findLink(db, token, now);
  return found === undefined ? undefined : { email: found.email };
}

export type ResetResult =
  | {
      ok: true;
      userId: string;
      name: string;
      email: string;
      sessionsEnded: number;
      workspace: { slug: string; name: string } | null;
    }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'password'; problem: PasswordProblem };

/**
 * Sets the new password. One transaction uses up the link, sets the password, and deletes the
 * person's sessions, any sign-in waiting for its code, and their other links.
 */
export async function resetPassword(
  db: Database,
  input: { token: string; password: string },
  now: Date,
): Promise<ResetResult> {
  const found = await findLink(db, input.token, now);
  if (found === undefined) return { ok: false, reason: 'invalid' };
  const problem = checkPassword(input.password, { email: found.email, name: found.name });
  if (problem) return { ok: false, reason: 'password', problem };
  // Hashed before the transaction starts, so no lock waits for Argon2id.
  const passwordHash = await hashPassword(input.password);

  const sessionsEnded = await db.transaction(async (tx): Promise<number | undefined> => {
    // Used up first, before the transaction reads anything: a second use at the same moment waits
    // for this row, then finds nothing to delete (as for invitations).
    const [used] = await tx
      .delete(passwordResetTokens)
      .where(and(eq(passwordResetTokens.id, found.id), gt(passwordResetTokens.expiresAt, now)));
    if (used.affectedRows !== 1) return undefined;

    const [changed] = await tx
      .update(accounts)
      .set({ password: passwordHash, updatedAt: now })
      .where(and(eq(accounts.userId, found.userId), eq(accounts.providerId, 'credential')));
    if (changed.affectedRows !== 1) throw new Error('the person has no password to reset');

    const [ended] = await tx.delete(sessions).where(eq(sessions.userId, found.userId));
    // A sign-in waiting for its code: Better Auth's 2FA plugin keeps it as a `2fa-…` row whose
    // value is the person's ID (its attempt counters are `2fa-attempts-…` rows with a count).
    await tx
      .delete(verifications)
      .where(and(like(verifications.identifier, '2fa-%'), eq(verifications.value, found.userId)));
    await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, found.userId));
    return ended.affectedRows;
  });
  if (sessionsEnded === undefined) return { ok: false, reason: 'invalid' };

  // One company per account (T23a): its workspace, while the person is still active there.
  const [workspace] = await db
    .select({ slug: companies.slug, name: companies.name })
    .from(memberships)
    .innerJoin(companies, eq(companies.id, memberships.companyId))
    .where(and(eq(memberships.userId, found.userId), eq(memberships.status, 'active')))
    .limit(1);
  return {
    ok: true,
    userId: found.userId,
    name: found.name,
    email: found.email,
    sessionsEnded,
    workspace: workspace ?? null,
  };
}
