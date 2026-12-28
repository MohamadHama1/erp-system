// Company sign-up (SPEC-identity §6, T18). Nothing is created until the email link is followed.
// The answer is the same whether or not the email already has an account, and both paths do the
// same slow work (an Argon2id hash and one email), so they also take about as long (AUTH-5).
import { randomUUID } from 'node:crypto';
import { and, eq, gt, lt, or } from 'drizzle-orm';
import {
  checkWorkspaceAddress,
  normalizeWorkspaceAddress,
  workspaceSkeleton,
} from '../../../shared/identity/workspace-address.ts';
import type { WorkspaceStatus } from '../../../shared/identity/signup.ts';
import { deleteOldRows } from '../../db/batches.ts';
import type { Database } from '../../db/client.ts';
import {
  accounts,
  companies,
  memberships,
  retiredWorkspaces,
  signupRequests,
  users,
  type countries,
} from '../../db/schema/index.ts';
import type { MailMessage } from '../../mail/mailer.ts';
import { signupAccountExistsEmail, signupVerificationEmail, type EmailLanguage } from './emails.ts';
import { checkPassword, hashPassword } from './passwords.ts';
import { hashLinkToken, newLinkToken } from './tokens.ts';

/** How long a verification link works (AUTH-7). */
export const signupLinkLifetimeMs = 24 * 60 * 60 * 1000;

export interface SignupInput {
  companyName: string;
  workspace: string;
  country: (typeof countries)[number];
  name: string;
  email: string;
  password: string;
  language: EmailLanguage;
}

export interface SignupDeps {
  db: Database;
  appOrigin: string;
  /** Hands an email over for sending, without waiting for it (see routes). */
  deliver: (message: MailMessage) => void;
}

/**
 * True while a deleted company's address, or one that looks like it, is still reserved (SPEC-privacy
 * §7): for 90 days, nobody can take it and receive the old company's bookmarks and links.
 */
async function isRetired(
  db: Pick<Database, 'select'>,
  address: string,
  now: Date,
): Promise<boolean> {
  const [retired] = await db
    .select({ freeFrom: retiredWorkspaces.freeFrom })
    .from(retiredWorkspaces)
    .where(
      and(
        eq(retiredWorkspaces.slugSkeleton, workspaceSkeleton(address)),
        gt(retiredWorkspaces.freeFrom, now),
      ),
    )
    .limit(1);
  return retired !== undefined;
}

/**
 * Free, taken, too close to an existing workspace, or against the format and reserved-word rules. A
 * deleted company's reserved address counts as taken: nothing says a company was deleted.
 */
export async function workspaceStatus(
  db: Database,
  typed: string,
  now: Date,
): Promise<WorkspaceStatus> {
  const address = normalizeWorkspaceAddress(typed);
  const check = checkWorkspaceAddress(address);
  if (!check.ok) return check.reason;
  const [existing] = await db
    .select({ slug: companies.slug })
    .from(companies)
    .where(or(eq(companies.slug, address), eq(companies.slugSkeleton, workspaceSkeleton(address))))
    .limit(1);
  if (existing !== undefined) return existing.slug === address ? 'taken' : 'look-alike';
  return (await isRetired(db, address, now)) ? 'taken' : 'free';
}

export type StartSignupResult =
  | { ok: true; outcome: 'requested' | 'account-exists' }
  | { ok: false; fields: Record<string, string> };

export async function startSignup(
  deps: SignupDeps,
  input: SignupInput,
  now: Date,
): Promise<StartSignupResult> {
  const workspace = normalizeWorkspaceAddress(input.workspace);
  const fields: Record<string, string> = {};
  const status = await workspaceStatus(deps.db, workspace, now);
  if (status !== 'free') fields['body.workspace'] = status;
  const passwordProblem = checkPassword(input.password, {
    email: input.email,
    name: input.name,
    companyName: input.companyName,
    workspace,
  });
  if (passwordProblem) fields['body.password'] = passwordProblem;
  if (Object.keys(fields).length > 0) return { ok: false, fields };

  // Hashed on both paths, so the time taken doesn't tell whether the email has an account.
  const passwordHash = await hashPassword(input.password);
  const [existing] = await deps.db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, input.email))
    .limit(1);

  if (existing !== undefined) {
    deps.deliver({
      to: input.email,
      ...signupAccountExistsEmail(input.language, `${deps.appOrigin}/login`),
    });
    return { ok: true, outcome: 'account-exists' };
  }

  const { token, hash } = newLinkToken();
  // A new request cancels older ones for the same email, and expired requests are cleared out,
  // without passing over the rows of someone who is signing up at this moment.
  await deps.db.delete(signupRequests).where(eq(signupRequests.email, input.email));
  await deleteOldRows(
    deps.db,
    signupRequests,
    [signupRequests.id],
    lt(signupRequests.expiresAt, now),
  );
  await deps.db.insert(signupRequests).values({
    id: randomUUID(),
    email: input.email,
    tokenHash: hash,
    companyName: input.companyName,
    slug: workspace,
    country: input.country,
    ownerName: input.name,
    passwordHash,
    language: input.language,
    expiresAt: new Date(now.getTime() + signupLinkLifetimeMs),
    createdAt: now,
  });
  deps.deliver({
    to: input.email,
    ...signupVerificationEmail(input.language, {
      name: input.name,
      companyName: input.companyName,
      workspaceUrl: `${deps.appOrigin}/c/${workspace}`,
      link: `${deps.appOrigin}/signup/verify#${token}`,
    }),
  });
  return { ok: true, outcome: 'requested' };
}

export type VerifySignupResult =
  | { ok: true; workspace: string; companyName: string; companyId: string; userId: string }
  | { ok: false; reason: 'invalid' | 'workspace-taken' };

/** The database's unique-key message, if this error (or what it wraps) is a duplicate key. */
function duplicateKeyMessage(error: unknown): string | undefined {
  for (let current: unknown = error; current instanceof Error; current = current.cause) {
    const { code, sqlMessage } = current as { code?: string; sqlMessage?: string };
    if (code === 'ER_DUP_ENTRY') return sqlMessage ?? current.message;
  }
  return undefined;
}

/**
 * Follows a verification link: the company, its Owner and their password are created in one
 * transaction, and the request is used up. The first person to verify gets a workspace address.
 */
export async function verifySignup(
  db: Database,
  token: string,
  now: Date,
): Promise<VerifySignupResult> {
  const tokenHash = hashLinkToken(token);
  try {
    return await db.transaction(async (tx) => {
      const [request] = await tx
        .select()
        .from(signupRequests)
        .where(and(eq(signupRequests.tokenHash, tokenHash), gt(signupRequests.expiresAt, now)))
        .limit(1);
      if (request === undefined) return { ok: false, reason: 'invalid' } as const;

      // Used up here, inside the transaction: a second click finds nothing (single use, AUTH-7).
      const [deleted] = await tx.delete(signupRequests).where(eq(signupRequests.id, request.id));
      if (deleted.affectedRows !== 1) return { ok: false, reason: 'invalid' } as const;

      const [existingUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, request.email))
        .limit(1);
      if (existingUser !== undefined) return { ok: false, reason: 'invalid' } as const;

      const [takenBy] = await tx
        .select({ id: companies.id })
        .from(companies)
        .where(
          or(
            eq(companies.slug, request.slug),
            eq(companies.slugSkeleton, workspaceSkeleton(request.slug)),
          ),
        )
        .limit(1);
      if (takenBy !== undefined || (await isRetired(tx, request.slug, now))) {
        return { ok: false, reason: 'workspace-taken' } as const;
      }

      const companyId = randomUUID();
      const userId = randomUUID();
      await tx.insert(companies).values({
        id: companyId,
        slug: request.slug,
        slugSkeleton: workspaceSkeleton(request.slug),
        name: request.companyName,
        country: request.country,
        createdAt: now,
      });
      await tx.insert(users).values({
        id: userId,
        name: request.ownerName,
        email: request.email,
        emailVerified: true, // they just followed the link sent to it
        emailLanguage: request.language, // the sign-up form's, until they sign in (T24)
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(accounts).values({
        id: randomUUID(),
        accountId: userId,
        providerId: 'credential',
        userId,
        password: request.passwordHash,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(memberships).values({
        id: randomUUID(),
        companyId,
        userId,
        role: 'owner',
        status: 'active',
        createdAt: now,
      });
      // Any other link sent to this email is no longer needed.
      await tx.delete(signupRequests).where(eq(signupRequests.email, request.email));
      return {
        ok: true,
        workspace: request.slug,
        companyName: request.companyName,
        companyId,
        userId,
      } as const;
    });
  } catch (error) {
    // Two people verifying the same address at the same moment: the unique keys decide.
    const message = duplicateKeyMessage(error);
    if (message?.includes('companies_slug')) return { ok: false, reason: 'workspace-taken' };
    if (message?.includes('users_email')) return { ok: false, reason: 'invalid' };
    throw error;
  }
}
