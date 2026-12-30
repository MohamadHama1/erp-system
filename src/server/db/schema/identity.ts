// Identity tables (SPEC-identity §5), from T18. `users` and `accounts` have the fields Better Auth's
// core schema expects (it's wired up in T19), so they're shared with it as they are. The rest are
// ours. IDs are random UUIDs, never sequential (TEN-1).
import {
  boolean,
  char,
  datetime,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

const id = () => varchar('id', { length: 36 }).primaryKey();
const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 });

export const languages = ['en', 'sv', 'de', 'ar'] as const;

/** One row per person, whatever companies they belong to (SPEC-identity §2, assumption 1). */
export const users = mysqlTable(
  'users',
  {
    id: id(),
    name: varchar('name', { length: 100 }).notNull(),
    /** Stored lowercased, so it's unique however it was typed. */
    email: varchar('email', { length: 254 }).notNull(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: varchar('image', { length: 500 }),
    /** On once the person has confirmed an authenticator app (SPEC-identity §8, T20). */
    twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
    /**
     * The language of the security alerts others' actions send this person (LOG-3, T24): the one
     * they last signed in, signed up or joined in.
     */
    emailLanguage: mysqlEnum('email_language', languages).notNull().default('en'),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [uniqueIndex('users_email_unique').on(table.email)],
);

/** Sign-in methods. V1 has only `credential`: the email and password (Argon2id, AUTH-2). */
export const accounts = mysqlTable(
  'accounts',
  {
    id: id(),
    /** For a credential account, the user's own ID (Better Auth's convention). */
    accountId: varchar('account_id', { length: 255 }).notNull(),
    providerId: varchar('provider_id', { length: 64 }).notNull(),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    password: varchar('password', { length: 255 }),
    // Better Auth's fields for social sign-in, which V1 doesn't use (SPEC-identity §16).
    accessToken: varchar('access_token', { length: 2048 }),
    refreshToken: varchar('refresh_token', { length: 2048 }),
    idToken: varchar('id_token', { length: 4096 }),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: varchar('scope', { length: 1024 }),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [
    index('accounts_user_id_idx').on(table.userId),
    uniqueIndex('accounts_provider_account_unique').on(table.providerId, table.accountId),
  ],
);

export const countries = ['SE', 'DE'] as const;

/** The workspace. The `company` module adds the profile (address, IDs, bank details) in T27. */
export const companies = mysqlTable(
  'companies',
  {
    id: id(),
    /** The workspace address: /c/<slug>. Fixed once the company exists (SPEC-identity §4). */
    slug: varchar('slug', { length: 40 }).notNull(),
    /** What the address looks like, so look-alikes of an existing workspace are refused. */
    slugSkeleton: varchar('slug_skeleton', { length: 40 }).notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    country: mysqlEnum('country', countries).notNull(),
    /** A demo company (SPEC-website §9, T24d): fictional, and deleted two hours after `createdAt`. */
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('companies_slug_unique').on(table.slug),
    uniqueIndex('companies_slug_skeleton_unique').on(table.slugSkeleton),
  ],
);

export const roles = ['owner', 'manager', 'employee'] as const;
export type Role = (typeof roles)[number];

/**
 * A person's place in a company, with their role. Every company keeps at least one active Owner. An
 * account belongs to one company only (SPEC-identity §2, T23a): the unique key on `user_id` makes the
 * database refuse a second membership, whatever the code does.
 */
export const memberships = mysqlTable(
  'memberships',
  {
    id: id(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id),
    role: mysqlEnum('role', roles).notNull(),
    status: mysqlEnum('status', ['active', 'disabled']).notNull().default('active'),
    createdAt: timestamp('created_at').notNull(),
    disabledAt: timestamp('disabled_at'),
  },
  (table) => [
    uniqueIndex('memberships_company_user_unique').on(table.companyId, table.userId),
    uniqueIndex('memberships_user_unique').on(table.userId),
  ],
);

/**
 * An invitation to join a company with a role (SPEC-identity §9, T21). The link works once and for
 * 7 days; the token is only stored as its SHA-256 hash. A new invitation to the same email in the
 * same company revokes the old one. Kept 30 days after it's used, revoked or expired (§5).
 */
export const invitations = mysqlTable(
  'invitations',
  {
    id: id(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    /** Stored lowercased, as users.email is, so the two can be compared. */
    email: varchar('email', { length: 254 }).notNull(),
    role: mysqlEnum('role', roles).notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    /**
     * The Owner who sent it. Empty once they're deleted (SPEC-privacy §6): the invitation still
     * works, and shows as sent by a former member.
     */
    invitedBy: varchar('invited_by', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    /** The language of the email, the one the Owner was using, for resends too. */
    language: mysqlEnum('language', languages).notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull(),
    acceptedAt: timestamp('accepted_at'),
    revokedAt: timestamp('revoked_at'),
  },
  (table) => [
    uniqueIndex('invitations_token_hash_unique').on(table.tokenHash),
    index('invitations_company_email_idx').on(table.companyId, table.email),
  ],
);

/**
 * A company sign-up waiting for its email to be verified (SPEC-identity §6). Nothing else exists
 * until the link is followed. The token is only stored as its SHA-256 hash (AUTH-7).
 */
export const signupRequests = mysqlTable(
  'signup_requests',
  {
    id: id(),
    email: varchar('email', { length: 254 }).notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    companyName: varchar('company_name', { length: 100 }).notNull(),
    slug: varchar('slug', { length: 40 }).notNull(),
    country: mysqlEnum('country', countries).notNull(),
    ownerName: varchar('owner_name', { length: 100 }).notNull(),
    /** Already hashed with Argon2id, so the password itself is never stored (AUTH-2). */
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    /** The language the emails go out in. */
    language: mysqlEnum('language', languages).notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('signup_requests_token_hash_unique').on(table.tokenHash),
    index('signup_requests_email_idx').on(table.email),
    index('signup_requests_expires_at_idx').on(table.expiresAt),
  ],
);

/**
 * Password reset links (SPEC-identity §9, "T22: design and threat model"). The token is only stored
 * as its SHA-256 hash, and works for 30 minutes (AUTH-6). A link is deleted when it's used, which
 * makes it single use, and a new request deletes the person's older links.
 */
export const passwordResetTokens = mysqlTable(
  'password_reset_tokens',
  {
    id: id(),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('password_reset_tokens_token_hash_unique').on(table.tokenHash),
    index('password_reset_tokens_user_id_idx').on(table.userId),
    index('password_reset_tokens_expires_at_idx').on(table.expiresAt),
  ],
);

/**
 * Sign-in sessions (SPEC-identity §7, T19). Better Auth creates and reads them; each one belongs to
 * one workspace, stamped when it's created, so a session can't cross companies (TEN-1). The token
 * is random, signed in the cookie and never logged (LOG-2).
 */
export const sessions = mysqlTable(
  'sessions',
  {
    id: id(),
    token: varchar('token', { length: 64 }).notNull(),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    /** Better Auth's 12-hour cap. The guard also checks idle time and the Owner's 8 hours (SES-2). */
    expiresAt: timestamp('expires_at').notNull(),
    /** Written by the guard at most once a minute, for the idle timeout. */
    lastSeenAt: timestamp('last_seen_at').notNull(),
    /** From Fastify's request.ip, never from a header the client sent (§7). */
    ipAddress: varchar('ip_address', { length: 45 }),
    userAgent: varchar('user_agent', { length: 255 }),
    /** The last time this session confirmed a 2FA code again (ADM-2, T20). */
    reauthenticatedAt: timestamp('reauthenticated_at'),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('sessions_token_unique').on(table.token),
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_company_id_idx').on(table.companyId),
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
);

/**
 * Each person's authenticator app and backup codes (SPEC-identity §8, T20). Better Auth's 2FA plugin
 * reads and updates the row; our own code creates it. Both secrets are credentials: never shown
 * again, logged or exported (DB-3, DB-6).
 */
export const twoFactors = mysqlTable(
  'two_factors',
  {
    id: id(),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The TOTP key, encrypted by Better Auth with the auth key (XChaCha20-Poly1305). */
    secret: text('secret').notNull(),
    /** The unused backup codes, as one AES-256-GCM-encrypted list (the AUTH-4 exception). */
    backupCodes: text('backup_codes').notNull(),
    /** False until the first code from the app has been checked. */
    verified: boolean('verified').notNull().default(false),
    /** Wrong codes in a row at sign-in; 10 lock 2FA for 15 minutes. */
    failedVerificationCount: int('failed_verification_count', { unsigned: true })
      .notNull()
      .default(0),
    lockedUntil: timestamp('locked_until'),
  },
  (table) => [uniqueIndex('two_factors_user_id_unique').on(table.userId)],
);

/**
 * Failed sign-ins per email, for the account slowdown (RATE-1, SPEC-identity §13). The key is a
 * keyed hash of the lowercased email, so the address isn't stored, and unknown emails are counted
 * the same way as real ones (AUTH-5). Deleted 24 hours after the last failure.
 */
export const loginThrottles = mysqlTable(
  'login_throttles',
  {
    key: varchar('key', { length: 64 }).primaryKey(),
    failures: int('failures', { unsigned: true }).notNull(),
    lastFailureAt: timestamp('last_failure_at').notNull(),
    /** No sign-in for this email is tried before then. */
    blockedUntil: timestamp('blocked_until'),
  },
  (table) => [index('login_throttles_last_failure_at_idx').on(table.lastFailureAt)],
);

/**
 * Better Auth's short-lived values (SPEC-identity §5). It checks for this table at startup. From T20
 * it holds the 2FA step between password and code (10 minutes). Expired rows are deleted.
 */
export const verifications = mysqlTable(
  'verifications',
  {
    id: id(),
    identifier: varchar('identifier', { length: 255 }).notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [
    index('verifications_identifier_idx').on(table.identifier),
    index('verifications_expires_at_idx').on(table.expiresAt),
  ],
);
