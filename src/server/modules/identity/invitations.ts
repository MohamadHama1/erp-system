// Invitations (SPEC-identity §9, "T21: design and threat model"). The Owner invites an email with a
// role. The link carries 32 random bytes and works once, for 7 days; only its SHA-256 hash is
// stored, and a resend or a new invitation to the same email cancels the old link (AUTH-6's rules).
// Accepting adds the membership in one transaction, with a compare-and-set on the invitation, so a
// link used twice at once still gives one membership.
import { randomUUID } from 'node:crypto';
import { and, eq, gt, inArray, isNull, lt, or } from 'drizzle-orm';
import type { InvitationInfo, PendingInvitation } from '../../../shared/identity/members.ts';
import type { Database } from '../../db/client.ts';
import {
  accounts,
  companies,
  invitations,
  memberships,
  users,
  type Role,
} from '../../db/schema/index.ts';
import type { EmailLanguage } from './emails.ts';
import { checkPassword, hashPassword, type PasswordProblem } from './passwords.ts';
import type { CompanyScope } from './scope.ts';
import { hashLinkToken, newLinkToken } from './tokens.ts';

const day = 24 * 60 * 60 * 1000;
/** How long an invitation link works (§9). */
export const invitationLifetimeMs = 7 * day;
/** How long an invitation is kept once it's used, revoked or expired (§5). */
export const invitationRetentionMs = 30 * day;

/** Not yet used or revoked, and not expired at `now`: the only invitations a link may use. */
const usable = (now: Date) =>
  and(
    isNull(invitations.acceptedAt),
    isNull(invitations.revokedAt),
    gt(invitations.expiresAt, now),
  );

type InvitationRow = typeof invitations.$inferSelect;

/** The names of these people, by ID. Users aren't company-owned, so they're read directly. */
async function namesOf(db: Database, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(inArray(users.id, [...new Set(ids)]));
  return new Map(rows.map((row) => [row.id, row.name]));
}

function asPending(row: InvitationRow, inviter: string, now: Date): PendingInvitation {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    invitedBy: inviter,
    expiresAt: row.expiresAt.toISOString(),
    expired: row.expiresAt.getTime() <= now.getTime(),
  };
}

/** The company's invitations not used or revoked yet, newest first. Expired ones are included. */
export async function listInvitations(
  scope: CompanyScope,
  db: Database,
  now: Date,
): Promise<PendingInvitation[]> {
  const rows = await scope
    .select()
    .from(invitations)
    .where(and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt)));
  const names = await namesOf(
    db,
    rows.map((row) => row.invitedBy),
  );
  return rows
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((row) => asPending(row, names.get(row.invitedBy) ?? '', now));
}

export interface NewInvitation {
  email: string;
  role: Role;
  language: EmailLanguage;
  invitedBy: { id: string; name: string };
}

export type InviteResult =
  | { ok: true; token: string; invitation: PendingInvitation }
  | { ok: false; reason: 'already-member' };

/**
 * Invites `email` to the company. Anyone who is already a member, active or switched off, is
 * refused: an Owner switches them on instead. An earlier invitation to the same email is revoked,
 * and the company's invitations past their 30 days are deleted.
 */
export async function createInvitation(
  scope: CompanyScope,
  db: Database,
  input: NewInvitation,
  now: Date,
): Promise<InviteResult> {
  const [person] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, input.email))
    .limit(1);
  if (person !== undefined) {
    const members = await scope.count(memberships, eq(memberships.userId, person.id));
    if (members > 0) return { ok: false, reason: 'already-member' };
  }

  const { token, hash } = newLinkToken();
  // The scope sets company_id on insert; the row returned has it too.
  const values = {
    id: randomUUID(),
    email: input.email,
    role: input.role,
    tokenHash: hash,
    invitedBy: input.invitedBy.id,
    language: input.language,
    expiresAt: new Date(now.getTime() + invitationLifetimeMs),
    createdAt: now,
    acceptedAt: null,
    revokedAt: null,
  };
  const row: InvitationRow = { ...values, companyId: scope.companyId };
  await scope.transaction(async (tx) => {
    const cutoff = new Date(now.getTime() - invitationRetentionMs);
    await tx
      .delete(invitations)
      .where(
        or(
          lt(invitations.acceptedAt, cutoff),
          lt(invitations.revokedAt, cutoff),
          lt(invitations.expiresAt, cutoff),
        ),
      );
    await tx
      .update(invitations)
      .set({ revokedAt: now })
      .where(
        and(
          eq(invitations.email, input.email),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
        ),
      );
    await tx.insert(invitations).values(values);
  });
  return { ok: true, token, invitation: asPending(row, input.invitedBy.name, now) };
}

/** An invitation of this company that hasn't been used or revoked, expired or not. */
export async function findOpenInvitation(
  scope: CompanyScope,
  id: string,
): Promise<InvitationRow | undefined> {
  const [row] = await scope
    .select()
    .from(invitations)
    .where(
      and(eq(invitations.id, id), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)),
    )
    .limit(1);
  return row;
}

/** A new link and 7 more days. The old link stops working. Undefined if it's used or revoked. */
export async function resendInvitation(
  scope: CompanyScope,
  db: Database,
  id: string,
  now: Date,
): Promise<{ token: string; invitation: PendingInvitation; row: InvitationRow } | undefined> {
  const { token, hash } = newLinkToken();
  const expiresAt = new Date(now.getTime() + invitationLifetimeMs);
  const [result] = await scope
    .update(invitations)
    .set({ tokenHash: hash, expiresAt })
    .where(
      and(eq(invitations.id, id), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)),
    );
  if (result.affectedRows !== 1) return undefined;
  const row = await findOpenInvitation(scope, id);
  if (row === undefined) return undefined;
  const names = await namesOf(db, [row.invitedBy]);
  return { token, row, invitation: asPending(row, names.get(row.invitedBy) ?? '', now) };
}

/**
 * Revokes an invitation that hasn't been used or revoked, and returns it; undefined if there's
 * none.
 */
export async function revokeInvitation(
  scope: CompanyScope,
  id: string,
  now: Date,
): Promise<InvitationRow | undefined> {
  const row = await findOpenInvitation(scope, id);
  if (row === undefined) return undefined;
  const [result] = await scope
    .update(invitations)
    .set({ revokedAt: now })
    .where(
      and(eq(invitations.id, id), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)),
    );
  return result.affectedRows === 1 ? row : undefined;
}

/** A usable invitation found by its link token, with its company. Before anyone is signed in. */
async function findByToken(db: Database, token: string, now: Date) {
  const [found] = await db
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      invitedBy: invitations.invitedBy,
      companyId: companies.id,
      workspace: companies.slug,
      companyName: companies.name,
    })
    .from(invitations)
    .innerJoin(companies, eq(companies.id, invitations.companyId))
    .where(and(eq(invitations.tokenHash, hashLinkToken(token)), usable(now)))
    .limit(1);
  return found;
}

/** What the link shows: the company, the role, the email, who sent it, and whether it has an account. */
export async function lookUpInvitation(
  db: Database,
  token: string,
  now: Date,
): Promise<InvitationInfo | undefined> {
  const found = await findByToken(db, token, now);
  if (found === undefined) return undefined;
  const [person] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, found.email))
    .limit(1);
  const names = await namesOf(db, [found.invitedBy]);
  return {
    company: { slug: found.workspace, name: found.companyName },
    role: found.role,
    email: found.email,
    invitedBy: names.get(found.invitedBy) ?? '',
    account: person === undefined ? 'new' : 'existing',
  };
}

/** For sign-in with an existing account: the usable invitation for this company, if the token is one. */
export async function invitationForSignIn(
  db: Database,
  token: string,
  companyId: string,
  now: Date,
): Promise<{ id: string; email: string } | undefined> {
  const found = await findByToken(db, token, now);
  return found?.companyId === companyId ? { id: found.id, email: found.email } : undefined;
}

/** The database's unique-key message, if this error (or what it wraps) is a duplicate key. */
function isDuplicateKey(error: unknown): boolean {
  for (let current: unknown = error; current instanceof Error; current = current.cause) {
    if ((current as { code?: string }).code === 'ER_DUP_ENTRY') return true;
  }
  return false;
}

export interface Joined {
  userId: string;
  companyId: string;
  workspace: string;
  companyName: string;
  role: Role;
}

export type AcceptResult =
  | ({ ok: true } & Joined)
  | { ok: false; reason: 'invalid' | 'account-exists' }
  | { ok: false; reason: 'password'; problem: PasswordProblem };

/**
 * A new person accepts: their account, password and membership are created, and the invitation is
 * used up, in one transaction. The email counts as verified: the link was sent to it.
 */
export async function acceptAsNewPerson(
  db: Database,
  input: { token: string; name: string; password: string },
  now: Date,
): Promise<AcceptResult> {
  const found = await findByToken(db, input.token, now);
  if (found === undefined) return { ok: false, reason: 'invalid' };
  const problem = checkPassword(input.password, {
    email: found.email,
    name: input.name,
    companyName: found.companyName,
    workspace: found.workspace,
  });
  if (problem) return { ok: false, reason: 'password', problem };
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, found.email))
    .limit(1);
  if (existing !== undefined) return { ok: false, reason: 'account-exists' };
  const passwordHash = await hashPassword(input.password);

  try {
    return await db.transaction(async (tx): Promise<AcceptResult> => {
      // Used up first, before the transaction reads anything: a second accept at the same moment
      // waits for this row, then finds nothing to update. (A read first would give MariaDB's
      // snapshot check a reason to refuse the update instead.) An account created meanwhile with
      // this email is caught by the unique key, which undoes it all.
      const [used] = await tx
        .update(invitations)
        .set({ acceptedAt: now })
        .where(and(eq(invitations.id, found.id), usable(now)));
      if (used.affectedRows !== 1) return { ok: false, reason: 'invalid' };

      const userId = randomUUID();
      await tx.insert(users).values({
        id: userId,
        name: input.name,
        email: found.email,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(accounts).values({
        id: randomUUID(),
        accountId: userId,
        providerId: 'credential',
        userId,
        password: passwordHash,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(memberships).values({
        id: randomUUID(),
        companyId: found.companyId,
        userId,
        role: found.role,
        status: 'active',
        createdAt: now,
      });
      return {
        ok: true,
        userId,
        companyId: found.companyId,
        workspace: found.workspace,
        companyName: found.companyName,
        role: found.role,
      };
    });
  } catch (error) {
    // Someone created an account with this email at the same moment.
    if (isDuplicateKey(error)) return { ok: false, reason: 'account-exists' };
    throw error;
  }
}

/**
 * Someone with an account has just signed in through the link (password, then code if 2FA is on):
 * the invitation is used up and the membership added. False when the invitation was used, revoked
 * or expired meanwhile, isn't for this person's email, or they're already a member.
 */
export async function claimInvitation(
  db: Database,
  invitationId: string,
  userId: string,
  now: Date,
): Promise<boolean> {
  const [person] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (person === undefined) return false;
  try {
    return await db.transaction(async (tx) => {
      // Used up first, as in acceptAsNewPerson.
      const [used] = await tx
        .update(invitations)
        .set({ acceptedAt: now })
        .where(
          and(eq(invitations.id, invitationId), eq(invitations.email, person.email), usable(now)),
        );
      if (used.affectedRows !== 1) return false;
      const [invitation] = await tx
        .select({ companyId: invitations.companyId, role: invitations.role })
        .from(invitations)
        .where(eq(invitations.id, invitationId))
        .limit(1);
      if (invitation === undefined) return false;
      await tx.insert(memberships).values({
        id: randomUUID(),
        companyId: invitation.companyId,
        userId,
        role: invitation.role,
        status: 'active',
        createdAt: now,
      });
      return true;
    });
  } catch (error) {
    if (isDuplicateKey(error)) return false; // already a member: the transaction rolled back
    throw error;
  }
}
