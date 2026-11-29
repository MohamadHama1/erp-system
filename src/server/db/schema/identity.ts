// Identity tables (SPEC-identity §5), from T18. `users` and `accounts` have the fields Better Auth's
// core schema expects (it's wired up in T19), so they're shared with it as they are. The rest are
// ours. IDs are random UUIDs, never sequential (TEN-1).
import {
  boolean,
  char,
  datetime,
  index,
  mysqlEnum,
  mysqlTable,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

const id = () => varchar('id', { length: 36 }).primaryKey();
const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 });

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
    createdAt: timestamp('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('companies_slug_unique').on(table.slug),
    uniqueIndex('companies_slug_skeleton_unique').on(table.slugSkeleton),
  ],
);

export const roles = ['owner', 'manager', 'employee'] as const;
export type Role = (typeof roles)[number];

/** A person's place in a company, with their role. Every company keeps at least one active Owner. */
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
    index('memberships_user_id_idx').on(table.userId),
  ],
);

export const languages = ['en', 'sv', 'de', 'ar'] as const;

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
