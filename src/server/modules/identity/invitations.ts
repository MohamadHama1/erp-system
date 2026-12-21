// Invitations (SPEC-identity §9, "T21: design and threat model"). The Owner invites an email with a
// role. The link carries 32 random bytes and works once, for 7 days; only its SHA-256 hash is
// stored, and a resend or a new invitation to the same email cancels the old link (AUTH-6's rules).
// Accepting creates the account and its membership in one transaction, with a compare-and-set on the
// invitation, so a link used twice at once still gives one membership. An account belongs to one
// company (T23a): an address that already has one can't accept, and nobody joins by signing in.
// From T26, the same transaction tells the person who sent the invitation that they joined.
import { randomUUID } from 'node:crypto';
import { and, eq, gt, inArray, isNull, lt, or } from 'drizzle-orm';
import type { InvitationInfo, PendingInvitation } from '../../../shared/identity/members.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import type { Database } from '../../db/client.ts';
import {
  accounts,
  companies,
  invitations,
  memberships,
  users,
  type Role,
} from '../../db/schema/index.ts';
import { notify } from '../notifications/notify.ts';
import type { EmailLanguage } from './emails.ts';
import { checkPassword, hashPassword, type PasswordProblem } from './passwords.ts';
import { forCompany, type CompanyScope } from './scope.ts';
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

/**
 * The names of these people, by ID. Users aren't company-owned, so they're read directly. An empty
 * ID is an inviter who has since been deleted (SPEC-privacy §6).
 */
async function namesOf(
  db: Database,
  ids: readonly (string | null)[],
): Promise<Map<string, string>> {
  const known = [...new Set(ids.filter((id) => id !== null))];
  if (known.length === 0) return new Map();
  const rows = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(inArray(users.id, known));
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** The inviter's name, or null for a former member. */
const inviterName = (names: Map<string, string>, id: string | null) =>
  id === null ? null : (names.get(id) ?? null);

function asPending(row: InvitationRow, inviter: string | null, now: Date): PendingInvitation {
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
    .map((row) => asPending(row, inviterName(names, row.invitedBy), now));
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
  return { token, row, invitation: asPending(row, inviterName(names, row.invitedBy), now) };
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
      language: invitations.language,
      companyId: companies.id,
      workspace: companies.slug,
      companyName: companies.name,
      country: companies.country,
    })
    .from(invitations)
    .innerJoin(companies, eq(companies.id, invitations.companyId))
    .where(and(eq(invitations.tokenHash, hashLinkToken(token)), usable(now)))
    .limit(1);
  return found;
}

/**
 * The company a working invitation link is for, so the person can read its staff privacy notice
 * before joining (SPEC-privacy §8.2, T29). Undefined for a link that doesn't work.
 */
export async function invitationCompany(
  db: Database,
  token: string,
  now: Date,
): Promise<{ id: string; name: string; country: CountryCode } | undefined> {
  const found = await findByToken(db, token, now);
  return found && { id: found.companyId, name: found.companyName, country: found.country };
}

/**
 * What the link shows: the company, the role, the email, who sent it, and whether the address has
 * an account already (then it can't be used). Nothing about any other company.
 */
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
    invitedBy: inviterName(names, found.invitedBy),
    account: person === undefined ? 'new' : 'existing',
  };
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
        // The invitation's language, until they sign in with their own (T24).
        emailLanguage: found.language,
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
      const membershipId = randomUUID();
      await tx.insert(memberships).values({
        id: membershipId,
        companyId: found.companyId,
        userId,
        role: found.role,
        status: 'active',
        createdAt: now,
      });
      // "Oskar Nyberg joined as Employee", to whoever sent the invitation, if they're still an
      // active member (SPEC-notifications §13, question 1).
      await notify(
        forCompany(tx, found.companyId),
        {
          recipients: found.invitedBy === null ? [] : [found.invitedBy],
          type: 'member.joined',
          subject: { kind: 'member', id: membershipId },
          actorUserId: userId,
          params: { role: found.role },
        },
        now,
      );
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
