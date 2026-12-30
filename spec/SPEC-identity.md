# Spec: identity — V1

- **Module:** `identity` (app.md §4). Tasks T17–T24 in `tasks/todo.md`.
- **Status:** approved by the owner on 2026-11-29, with the recommendations for Open questions 1–5. This is the GEN-2 approval for the login flows it describes.
- **Checked:** 2026-11-29, against Better Auth 1.7.29's docs and source (§3). Rechecked for 1.7.30, the version installed in T19, on 2026-12-09.

## 1. Objective

Many companies use one installation. Each company is a **workspace** with its own address, its own people and its own data. No company ever sees another's (TEN-1).

**What it covers:**
- **Tenancy:** companies, the workspace address, and one scoped data layer for every company-owned table.
- **Company sign-up** from the website, with email verification.
- **Sign-in:**
  - first the workspace, then the person's own email, password and TOTP code
  - there are no shared company passwords
- **Sessions:** bound to one workspace, with idle and total timeouts.
- **2FA:**
  - TOTP for every role, set up at first sign-in
  - one-time backup codes
- **Employee accounts:**
  - by email invitation, with a role
  - switching an account off signs it out everywhere
- **Password reset** by email.
- **Roles and permissions:**
  - the approved matrix as code
  - checked on the server for every request
- **The security log**, with alerts by email.

**User stories:**
- **Owner:** "I create my company from the website, set up 2FA, and invite my staff with the right role. I can switch someone off and see who signed in."
- **Manager or Employee:** "I open my company's address, sign in with my own email, password and code, and only see what my role allows."
- **Anyone:** "If I forget my workspace or password, I can get it by email, and nobody can use those forms to find out who has an account."

## 2. Decisions this spec builds on

- plan.md Open questions 3 and 4 (approved 2026-11-29):
  - workspace first, then each person's own login
  - `/c/<workspace>` until subdomains (T64)
- app.md §5: the identity criteria and the permission matrix (approved).
- app.md §6: Better Auth with Argon2id via `@node-rs/argon2`, "checked against AUTH and SES rules in this spec" (§3).

**Assumptions** (correct any that are wrong):
1. **One account per person, in one company** (changed 2026-12-11, see "T23a" below).
   - A person's email, password and 2FA belong to their account, and the account belongs to one company, through one membership.
   - Someone who works for two companies uses a different email address for each.
   - Each session is for one workspace (Open question 2).
   - Until 2026-12-11 this read "One account per person, many memberships": one account could be a member of several companies.
2. **The Owner is the admin.**
   - ADM-2 and SES-2's admin rules apply to the Owner role.
   - That means 15 minutes idle, 8 hours total, re-authentication for destructive actions, and MFA required.
   - Managers and Employees get the user rules: 30 minutes idle, 12 hours total.
3. **Sign-up asks for the company name, the workspace address and the country.**
   - It doesn't ask for the postal address, despite the wording in app.md §5.
   - The postal address, IDs and bank details belong to the `company` module (T27).
4. **One workspace at a time per browser.** Signing in to company B ends the session for company A.

### T23a: one company per account (approved and built 2026-12-11)

**The owner's decision (2026-12-11):** "each company, will have it is own members and these members accounts only belong to this company and can not belong to any other company". This replaces assumption 1 and the answer to open question 2 (§17). The owner approved this section on 2026-12-11 ("Approve T23a"). Until T23a is built, the app works as before.

**The model:**
- An account (email, password and 2FA) belongs to exactly one company, through one membership.
- An email address stays unique across ERP System, as now. So an address can belong to one company only, and someone who works for two companies uses a different address for each.
- **What follows from it:**
  - Switching an account off keeps it tied to its company. Its address can join another company only once the account is deleted (`privacy`, T28).
  - Nobody can create a second company from an existing account. §16 already rules that out of V1; now it's never possible.
- **Rejected:** a separate account for each company with the same email (open question 2's alternative). Better Auth finds accounts by email across the whole app, so that would mean replacing its sign-in, password and 2FA lookups. It's far more change for the same separation.

**What changes:**
1. **The database:** a unique key on `memberships.user_id` (migration 0006). MariaDB itself then refuses a second membership for an account, whatever the code does.
   - Production has no identity data yet: DB-1 is still open and identity has never been deployed.
   - A database that still has an account in two companies stops the migration with a duplicate-key error. Nothing is deleted silently. The local database first drops Elin's second membership (see the seed change).
2. **Invitations (T21):**
   - **Inviting** doesn't change for the Owner. An address with an account in another company gets an invitation like anyone else. The Owner learns nothing about other companies (TEN-1).
   - **Opening that invitation** shows the company and the role, then says: "This email address already has an ERP System account, and an account belongs to one company only. Ask {invitedBy} to invite another address." There's no sign-in and nothing to accept.
   - **Removed:** joining with an existing account's password and code. That means the invitation token on the sign-in and code routes, `joining` in the auth hook, `finishJoining`, `invitationForSignIn`, and that path on the invitation page. The two routes then refuse the field (422).
   - **Accepting as a new person** doesn't change. If the address gets an account in between, it still answers "already has an account".
3. **Sign-up (T18):** no change. An address that already has an account still gets the "account exists" email, with links to sign in and to reset the password.
4. **Password reset (T22):** afterwards, the page offers sign-in to the person's one workspace, or none if they're switched off. The list for several workspaces goes, and the answer carries one workspace or none.
5. **"Forgot your workspace?" (T19):** no change. The email now lists one workspace at most.
6. **The Owner's 2FA reset (T23):** the "also opens another workspace" check goes, with its 409 `OTHER_WORKSPACES`, its message on the members page and its test. The unique key guarantees it.
7. **Sessions:** no change. A session is for one workspace, and one sent to another workspace is still refused.
8. **The seed:** Elin Sandberg stays a bookkeeper at Nordvik & Lund only. Bergmann Haustechnik gets its own fictional bookkeeper, Sabine Krüger, as an Employee, so both companies keep the same roles.

**Threat model (GEN-1):**

| STRIDE | Threat | Control | Test |
|---|---|---|---|
| Information disclosure | An Owner learns that an address uses ERP System elsewhere | Inviting answers the same for every address that isn't already a member of this company | An invitation to an address with an account in B answers 201, with nothing about B |
| Information disclosure | The invitation page shows another company's details | The page shows only the inviting company, and the message names no other | The lookup answer for that address has no field from B |
| Elevation of privilege | An account ends up in two companies through a race: two invitations, or an invitation and a sign-up | Unique keys on `users.email` and `memberships.user_id`, inside each transaction | Two acceptances of the same address at once: one account and one membership |
| Tampering | A crafted request joins with an existing account | The join path is removed, and the sign-in and code routes refuse an invitation field | Sign-in with an invitation field gets 422 and adds no membership |

**Tests:**
- Adding a second membership for an account fails with a duplicate key, in the scope tests and the TEN-1 schema check.
- Opening an invitation sent to an address that has an account shows the message, and nothing can be accepted.
- Where the scope and tenancy tests used one person in both companies, they use rows that can still exist in both, such as invitations to the same address. Joins and filters stay checked across companies.
- The end-to-end test of joining with an existing account becomes a test of the message.
- The sweep of every route (T23) and the TEN-1 sweep run unchanged.

**Rules touched:** GEN-2 (a login change, approved by the owner on 2026-12-11), TEN-1, AUTH-5, INP-1, ADM-3.

**Not changed:** sign-in, 2FA, roles, switching off and on, and the rate limits. No new dependency, service or data.

**Building it:** as T23a, on top of T23 and before T24. It updates assumption 1, open question 2, §4's seed and threat table, and §9's invitation text to match.

### As built in T23a

- **As designed above.** The unique key, the invitation card, the removed join path, the reset page, the T23 reset and the seed are the ones listed there.
- **Files:**
  - `migrations/0006_identity_one_company.sql`: the unique key on `memberships.user_id`
  - `auth.ts`, `session-routes.ts` and `two-factor-routes.ts`: the join path is gone. Only an active member gets a session.
  - `invitations.ts`: `invitationForSignIn` and `claimInvitation` are gone
  - `InvitationPage.tsx`: the form for someone new, or a card that says the address already has an account. Its heading takes focus, and it has nothing to fill in.
  - `PasswordResetPage.tsx`: sign-in to the person's workspace, or the general sign-in if they're switched off
  - `seed.ts`: a bookkeeper for each company
- **Found while building:**
  - **Drizzle wrote the migration in the wrong order.** It dropped the old index on `user_id` before adding the unique key, but the foreign key on `user_id` needs an index, so MariaDB would refuse the drop. The migration adds the key first.
  - **The code step's body** had become the same as re-authentication's, so both routes now use one schema (`twoFactorCodeBody`).
  - **The seed** used to reuse an existing account for a person. It now makes a new account for each person, and an email that already has one stops the seed, keeping nothing of that company.
  - **The local database** had no account in two companies, so migration 0006 applied with nothing removed.
  - **"Forgot your workspace?"** is unchanged, as planned. Its email lists the person's one workspace.
- **The tests:**
  - `members.db.test.ts`:
    - the link says the address has an account and names no other company
    - accepting is refused and the account stays where it was
    - both sign-in steps refuse an invitation field (422)
    - two companies' invitations to the same new address, accepted at once, give one account and one membership
    - the database refuses a second membership
  - **The scope tests** check joins with invitations to the same address in both companies, and that even company A's own scope can't give B's Owner a membership.
  - **The TEN-1 sweep** checks the unique key in the schema, and signs in as an A-only Employee.
  - **The session, 2FA, password reset, seed and T23 reset tests** no longer have anyone in both companies. A step started in one workspace and sent to another is refused (`TWO_FACTOR_EXPIRED`).
  - **Browser tests:** an address with an account in the other workspace sees why it can't join. The TEN-1 and "forgot your workspace" tests use people from one company.
- **Checks:** 1,757 unit and database tests and 92 browser tests pass. Typecheck, lint, formatting, knip and `drizzle-kit check` are clean. Eight deliberate breakages were each caught:
  - a non-unique key in the migration
  - no unique key in the schema
  - the link hiding an existing account
  - sign-in taking an invitation field again
  - the code step taking one again
  - the reset page offering a switched-off workspace
  - the seed sharing a person again
  - the invitation page showing the form for an existing account (a browser test)

## 3. Better Auth against the rules

Better Auth 1.7.29 is MIT-licensed. Its docs and source were checked on 2026-11-29. T19 installs 1.7.30 (approved 2026-12-09), which changes nothing in this table.

| Rule | What Better Auth does | How the gap is closed |
|---|---|---|
| AUTH-1 | A maintained library, with sessions in the database and replaceable hashing | Used as the auth library |
| AUTH-2 | `emailAndPassword.password.hash/verify` take our functions | Argon2id with 19 MiB, 2 iterations, parallelism 1, via `@node-rs/argon2` |
| AUTH-3 | Length limits only (`minPasswordLength` 8, `maxPasswordLength` 128) | Set to 12 and 128. Our check rejects breached passwords (Open question 3) |
| AUTH-4 | The `twoFactor` plugin: TOTP with 6 digits and 30 seconds, the secret encrypted with the auth secret, 10 backup codes, and a per-account lockout. **2FA is opt-in per user.** **Backup codes can only be stored plain or encrypted, not hashed**, because it decrypts them to compare. | Our session guard won't let anyone without 2FA past the 2FA setup screen. Backup codes are encrypted with a dedicated AES-256-GCM key, under an **AUTH-4 exception** approved on 2026-11-29 (Open question 1). |
| AUTH-5 | `/request-password-reset` always answers the same. Sign-up hides existing emails only with `requireEmailVerification`. | Sign-up, sign-in, reset and "forgot workspace" are our own routes, with one response each (§6, §8) |
| AUTH-6 | Reset tokens are 24 characters, single use and optionally hashed. **New requests don't cancel older tokens.** `revokeSessionsOnPasswordReset` exists. | **Our own reset flow** (§9): 32 random bytes, a SHA-256 hash, 30 minutes, single use, older links cancelled, every session ended, a notification email |
| AUTH-7 | **The email verification token is a signed JWT. It isn't stored and isn't single-use.** | Our own verification token for sign-up (§6), with the AUTH-6 rules and 24 hours |
| SES-1 | Name `better-auth.session_token`, `SameSite=Lax` by default. **It always adds `__Secure-` when secure cookies are on**, so `__Host-` can't be the name that way. | Its secure prefix is switched off and the attributes are set directly: name `__Host-erp_session`, `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, no `Domain`. A test reads `Set-Cookie` (SES-1 Done when). If it doesn't hold, the fallback is `__Secure-` with no `Domain`, recorded as an exception. |
| SES-2 | `expiresIn` with a sliding `updateAge`. **No total-lifetime cap and no idle timeout of its own.** | Refresh is off (`disableSessionRefresh`) and `expiresIn` is the 12-hour cap. Our guard checks idle time and the Owner's 8-hour cap against `lastSeenAt` and `createdAt` (§7). |
| ADM-1…3 | The organization plugin has roles and invitations, but its 48-hour invites, logged-in-only acceptance and own roles don't fit | **Not used.** Companies, memberships, invitations and the permission matrix are our own tables and code (§4, §10, §11), so tenancy stays in one place (TEN-1) |
| RATE-1 | Its own limiter defaults to memory | Off. Our database limiter from T08 covers every identity route (§13). |

**Also set:**
- **Telemetry off** (`telemetry: { enabled: false }`), with a test that the app makes no outbound calls. No third-party service is added.
- **Its HTTP endpoints aren't mounted.** Every flow is one of our routes calling `auth.api.*` on the server. That way CSRF, rate limits, the workspace check, generic errors and security events are in one place.
- **Its secret** comes from `COOKIE_SECRET` through `deriveKey(…, 'auth')`, so there's no new environment variable.

**Known and accepted:**
- **Session tokens are stored as they are in the database, not hashed.** No rule requires a hash.
- The tokens are random, signed in the cookie, short-lived, and the database is locked down (DB-1).

## 4. Tenancy and TEN-1

**The rule** (added to security_Rules.md on 2026-11-29):

> **TEN-1 · Tenant isolation (Critical).** Now in security_Rules.md §3.
> - Every company-owned row has a `company_id`.
> - The server takes the company from the session, and the workspace in the URL must match it. It never takes it from the request body or query.
> - All company-owned data goes through one scoped data layer, which adds `company_id` to every query, including counts, joins, updates and deletes.
> - IDs are random, not sequential.
> - A record from another company answers 404, the same as a missing one.
>
> *Done when:* a test sweep signs in as a user of company A and, for every route and resource type, tries to read, list, count, change and delete company B's records:
> - by ID
> - by filter
> - by putting B's workspace in the URL
>
> Every attempt gets 404 with no B data in the response, and a session from A is refused on B's workspace.

**How it's built:**
- **Tenant resolver.** One function finds the company from the path: `/c/<workspace>/…` in the browser, `/api/c/<workspace>/…` for the API. From T64 it also reads the subdomain. No other code reads the workspace.
- **Scoped data layer.**
  - `forCompany(companyId)` returns the only way to reach company-owned tables.
  - Each module's `db.ts` gets a scope, never the raw client.
  - A lint rule stops any import of the raw database client outside `src/server/db/` and identity's own tables.
- **IDs:** `crypto.randomUUID()` for every row, in `varchar(36)`.
- **Tests:** the TEN-1 sweep lives in `tests/tenancy.db.test.ts` and grows with every module (T18a). Seed data has two companies, one Swedish and one German.

### T18a: design and threat model (GEN-1)

**The scope** (`scope.ts`). `forCompany(db, companyId)` returns Drizzle's own query builders, with the company added at every point where a query could reach another company. Modules keep Drizzle's types and syntax.

| Operation | What the scope does |
|---|---|
| `select().from(t)` | Only company tables. Adds `t.company_id = ?` to the `WHERE` |
| `.where(…)` | Combines it with the company condition. Drizzle replaces an earlier `.where()`, so the condition is added again on every call |
| `.innerJoin(t2, on)`, `.leftJoin(t2, on)` | Only company tables. Adds `t2.company_id = ?` to the `ON` |
| `rightJoin`, `crossJoin`, lateral joins, joins to tables without `company_id`, `from(sql…)` or a subquery | Refused. People's names come from identity, not from a join to `users` |
| `union`, `intersect`, `except` (and their `All` forms) | Refused: they run a second query through the scope's connection, and Drizzle's `QueryBuilder` can build one with no company in it |
| `count(t, where)` | Counts this company's rows only |
| `insert(t).values(…)` | Sets `company_id`. A row that names a company is refused, even this one. `onDuplicateKeyUpdate` and insert-from-select are refused, because a key from another company could update its row |
| `update(t).set(…)` | Refuses `company_id` in `set`, so a row can't be moved to another company. The `WHERE` always has the company |
| `delete(t)` | The `WHERE` always has the company, even with no `.where()` |
| `transaction(fn)` | `fn` gets a scope on the transaction |

**Threat model:**

| Abuse case | Defence | Test |
|---|---|---|
| A module forgets `company_id` in a query | The scope adds it. Outside `src/server/db/`, identity, the rate limiter and the app's start-up files, ESLint refuses imports of the raw client, `mysql2`, Drizzle's driver and its standalone `QueryBuilder` | Scope tests; the lint rule is proven to fire |
| A query built without the scope, run through it with `union` | Set operators refused; `QueryBuilder` kept out of modules by ESLint | Each set operator is refused |
| SQL written by hand in a `sql` template, such as a subquery on another table | The scope can't see inside it. Code review checks every `sql` template in module code | Code review (security pass 5) |
| A second `.where()` drops the company condition | The condition is added on every call | Two `.where()` calls still return one company's rows |
| An ID or filter from company B | Combined with A's company, so nothing matches | The sweep: read, list, count, change and delete B's rows by ID and by filter |
| Moving a row to B, or writing one for B | `company_id` refused in `set` and in `values`. Upserts refused | Each is refused, and B's rows are unchanged |
| A join that reaches B's rows or every user | Joins only to company tables, each with the company in its `ON` | A self-join through a value both companies have (an invitation to the same address) returns no B rows |
| A new company table without a sweep | The sweep finds every table with `company_id` in the schema, and fails if a table has no seed rows for both companies | Schema check |
| A new table without `company_id` | Allowed only if COMPLIANCE.md §2 lists it | Schema check against COMPLIANCE.md |
| Guessable IDs | Every `id` key is `varchar(36)` with `crypto.randomUUID()` | Schema check |
| A company route outside the workspace path | Every route must be public, under `/api/c/:workspace/` with a sweep entry, or listed as account-level with a reason | Route inventory check |

**Rules touched:** TEN-1, ADM-1, INP-3, DB-6 (fictional seed data only).

**Not in T18a:** the tenant resolver and the session check on `/c/<workspace>` come with sign-in (T19). The sweep's per-route checks (404 with no B data, and A's session refused on B's workspace) start with the first company routes.

### As built in T18a

- **The scope:** `src/server/modules/identity/scope.ts`, as in the table above.
  - Drizzle only allows a second `.where()` in its `$dynamic()` mode, and there it keeps just the last one. The scope adds the company to every call, and its tests use that mode.
  - The tests run against MariaDB. Three deliberate breakages were each caught before the build was kept: dropping the company from `.where()`, from joins, and the `company_id` checks on writes.
  - A final review found that `union` could run a query built with Drizzle's `QueryBuilder` (no company in it) through the scope. Set operators are now refused, and ESLint keeps `QueryBuilder` out of modules. Tests were written first and failed before the fix.
- **The route inventory:** `app.routeInventory` lists every route with its methods and access. It's kept by the startup check in `http/access.ts`. The TEN-1 sweep uses it now, and the ADM-1 sweep will in T23.
- **The sweep:** `tests/tenancy.db.test.ts` checks:
  - **the schema:** every table with `company_id` has a sweep entry; every table without one is listed in COMPLIANCE.md §2; there are no auto-increment columns; and every `id` is a `varchar(36)` primary key
  - **every company table:** run against the seed's two companies
  - **every route:** each must be public, have a sweep entry, or be listed as account-level
- **The lint rule:** in `eslint.config.js`. `tests/tenancy-lint.test.ts` proves it fires on value and type imports, and on the client and the drivers.
- **The seed:** `seed.ts`, wired into `pnpm db:seed`:
  - **Nordvik & Lund AB** (SE): Owner, Manager and two Employees
  - **Bergmann Haustechnik GmbH** (DE): the same roles
  - Each company has its own bookkeeper: Elin Sandberg at Nordvik & Lund, and Sabine Krüger at Bergmann Haustechnik. Nobody is in both, because an account belongs to one company (T23a).
  - Emails are under `.example`, and nobody has a password until T19.
  - It's safe to run again: a workspace that exists, or a look-alike of it, is left alone.

**The workspace address:**
- 3–40 characters: lowercase `a–z`, digits and single hyphens. It starts with a letter and doesn't end with a hyphen.
- **Reserved words** are refused:
  - `www`, `api`, `admin`, `app`, `c`, `login`, `signup`, `assets`, `static`, `mail`, `smtp`, `support`, `help`, `status`, `billing`, `docs`, `blog`, `security`
  - and the app's own route names
- **Look-alikes are refused.** An address whose "skeleton" (0→o, 1→l, 5→s, rn→m, and no hyphens) matches an existing workspace or a reserved word is refused.
- It's fixed once the company exists. Changing it is deferred (§16).

## 5. Data model

The identity tables, all in Drizzle with migrations. Better Auth's tables are generated into our schema, so our code owns them.

| Table | Key columns | Notes |
|---|---|---|
| `user` (Better Auth) | id, name, email (unique), emailVerified, twoFactorEnabled, language, design, theme | One per person. Preferences move here from `localStorage` (SPEC-platform §8.3) |
| `account` (Better Auth) | userId, providerId `credential`, password (Argon2id) | |
| `session` (Better Auth) | token, userId, expiresAt, ipAddress, userAgent + **companyId, lastSeenAt, reauthenticatedAt** | One workspace per session |
| `two_factor` (Better Auth) | userId, secret (encrypted), backupCodes (encrypted) | |
| `verification` (Better Auth) | identifier, value, expiresAt | Only for Better Auth's 2FA step (10 minutes) |
| `companies` | id, slug (unique), slugSkeleton (unique), name, country `SE`/`DE`, createdAt | The workspace. The `company` module adds the profile |
| `memberships` | id, companyId, userId, role `owner`/`manager`/`employee`, status `active`/`disabled`, createdAt, disabledAt | Unique on (companyId, userId). At least one active Owner per company, always |
| `invitations` | id, companyId, email, role, tokenHash, invitedBy, expiresAt (7 days), acceptedAt, revokedAt | A new invite to the same email cancels the old one |
| `signup_requests` | id, email, tokenHash, companyName, slug, country, passwordHash, expiresAt (24 h) | Nothing is created until the email is verified (§6) |
| `password_reset_tokens` | id, userId, tokenHash, expiresAt (30 min), createdAt | A link is deleted when used, so there's no `usedAt` (T22) |
| `security_events` | id, createdAt, event, outcome, companyId (empty before sign-in), userId, targetUserId, ip, userAgent, requestId, method, path, details | Append-only: database triggers refuse any update, and any delete younger than 90 days (LOG-4, T24) |
| `known_devices` | id, userId, tokenHash, createdAt, lastSeenAt | An Owner's devices, for the new-device alert (LOG-3, T24) |
| `owner_countries` | userId, country, lastSeenAt | The countries an Owner has signed in from, for the new-country alert (LOG-3, T24) |

- **Tokens** for sign-up, invitations and resets are 32 bytes from `crypto.randomBytes`, sent in the link, and stored only as a SHA-256 hash.
- **Retention:**

  | What | Kept for |
  |---|---|
  | Expired sessions and tokens | Deleted by the daily job (SPEC-privacy §10, T30) |
  | Sign-up requests | 24 hours |
  | Used or expired invitations | 30 days |
  | The security log | 90 days (LOG-4) |
  | Disabled memberships | Until the `privacy` module deletes the person |

- **COMPLIANCE.md** is created in T18 with every column classified (DB-6):
  - email, name, IP and user agent: personal
  - the password hash, TOTP secret and backup codes: credentials, never shown or exported

## 6. Company sign-up (T18)

**Route:** `/signup`, with `POST /api/signup` to start and `POST /api/signup/verify` to finish.

1. **The form:** company name, workspace address, country (SE/DE), the Owner's name, email and password.
   - The address is checked as it's typed, by `GET /api/workspaces/available?address=`.
   - That check is rate limited, and answers only whether the address is free, taken, too like an existing one, or against the rules.
2. **The answer is always "Check your email".**
   - **New email:** a sign-up request is stored with the password already hashed, and a verification link goes out. It lasts 24 hours and works once (AUTH-7).
   - **Email that already has an account:** nothing is stored. That person gets an email saying an account already exists, with links to sign in and to reset the password.
   - **Either way,** the response and its timing are the same (AUTH-5).
3. **Following the link:**
   - The address is checked again (first to verify wins), then the company, the user, their password and an Owner membership are created in one transaction.
   - The Owner is signed in to the new workspace and sent straight to 2FA setup (from T19 and T20; see "As built in T18").
4. **Bot protection, free:**
   - a hidden honeypot field
   - a minimum time to fill the form
   - 5 sign-ups per hour per IP (RATE-1)
   - the email verification itself

   There's no CAPTCHA service (Open question 4).

### As built in T18

- **Scope (owner's decision, 2026-11-29):** T18 ends at "Your company is ready" after the link is followed. Signing the new Owner in comes with T19, and 2FA setup with T20.
- **Packages** (owner-approved, licences checked): `@node-rs/argon2` 2.2.2 (MIT) and `nodemailer` 10.6.1 (MIT-0, with its own types). Nodemailer moved forward from T21, because sign-up sends the first email.
- **Routes:**

  | Route | Does | Limit |
  |---|---|---|
  | `GET /api/signup/form` | Hands out the form timer: the time, signed with HMAC | general |
  | `GET /api/workspaces/available?address=` | Answers `free`, `taken`, `look-alike`, `format` or `reserved` | 30 a minute per IP |
  | `POST /api/signup` | Always `202 { status: 'check-email' }`, or 422 with field codes for the workspace address and the password | 5 an hour per IP |
  | `POST /api/signup/verify` | `201 { workspace, companyName }`, `410 LINK_INVALID` or `409 WORKSPACE_TAKEN` | 10 per 15 minutes per IP |

- **The workspace-address rules** (`src/shared/identity/workspace-address.ts`) are shared with the form.
  - Reserved words include the app's paths and future subdomains.
  - Look-alikes are compared by "skeleton": 0→o, 1 and i→l, 5→s, rn→m, no hyphens.
- **Bot checks:**
  - A filled-in honeypot, a form sent within 3 seconds, or a forged timer gets the normal 202, but nothing is stored or sent, and `signup_blocked` is logged.
  - A form older than 2 hours asks for a reload.
- **AUTH-5:** both paths hash the password with Argon2id and hand one email to the mailer without waiting for it, so neither the answer nor its timing shows whether the email has an account.
- **Passwords** (AUTH-3) are refused when they're:
  - shorter than 12 or longer than 128 characters
  - on the breached list (`data/breached-passwords.txt`, SecLists, MIT), including after their trailing digits and symbols are removed
  - built from the person's name, email, company name or workspace address
- **Verification links:** the token is in the link's `#fragment`. Browsers never send that to a server, and the page removes it from the address bar at once.
- **Tables:** `users`, `accounts` (Better Auth's core fields), `companies`, `memberships` and `signup_requests` (migration `0001_identity_signup`).
- **Tests:**
  - API tests against the test database, for every path above
  - browser tests: the whole flow with the email read from Mailpit, and the Arabic form on a phone
- **Mailpit:**
  - Playwright starts it on ports 1125 and 8125.
  - CI runs Mailpit 1.34.0, pinned by digest.
  - Development uses Mailpit on 1025 and 8025.

## 7. Sign-in and sessions (T19)

**Routes:**
- **Website:** `/`.
- **Workspace step:** `/login`.
- **Employee login:** `/c/<workspace>/login`.
- **The app:** under `/c/<workspace>/…`, so the routes the shell has today move there.

**Step 1, the workspace:**
- The visitor types the workspace address. An unknown address says so, because addresses are public anyway, like a URL. The step is rate limited.
- **"Forgot your workspace?"** asks for an email and always answers "Check your email". The email lists the workspaces where that address is an active member (AUTH-5, 3 per hour per email).

**Step 2, the person (`POST /api/c/<workspace>/session`):**
1. Email and password go to `auth.api.signInEmail` on the server.
2. If the password is right but the person isn't an active member of this workspace, the answer is the same as a wrong password, after the same work (AUTH-5).
3. **Then 2FA:**
   - If 2FA is on, the next step asks for the TOTP code or a backup code (`POST /api/c/<workspace>/session/2fa`). The step lasts 10 minutes.
   - If 2FA isn't set up yet, the session is created but can reach only the 2FA setup routes (§8).
4. **The session** gets the workspace's `companyId`, and the cookie is set (SES-1). Every login gets a new session ID.

**The session guard** runs on every non-public request. It refuses the request when:
- there's no valid session (401)
- the session's company isn't the workspace in the URL (401, so A's session is refused in B)
- the membership is disabled or gone (401, and the session is deleted)
- it has been idle too long, or open too long:

  | Role | Idle | Total |
  |---|---|---|
  | Owner | 15 minutes | 8 hours |
  | Manager, Employee | 30 minutes | 12 hours |

- 2FA isn't set up, for anything except the 2FA setup routes

`lastSeenAt` is written at most once a minute.

**Other session events:**
- **Logout** (`DELETE /api/c/<workspace>/session`) deletes the session on the server.
- **A role change, an account switched off, or a password reset** deletes that person's sessions. They sign in again and get a new ID (SES-2).
- **The UI:** sign-in in all four languages, with Arabic mirrored. The session ends with a message, not an error page.

### T19: design and threat model (GEN-1)

Checked against Better Auth 1.7.30's source on 2026-12-09: the cookie settings, `disableSessionRefresh`, the dummy hash for unknown emails, and the `session.create.before` hook all work as §3 says.

**How it's built:**
- **`auth.ts`:**
  - Better Auth over the Drizzle adapter, on `users`, `accounts` and a new `sessions` table. IDs are `crypto.randomUUID()`.
  - Passwords: Argon2id through `passwords.ts`, 12 to 128 characters.
  - Sessions: `expiresIn` 12 hours, `disableSessionRefresh`, no cookie cache, and its rate limiter and telemetry off.
  - The cookie:
    - name `__Host-erp_session` in production, `erp_session` over plain HTTP locally (as `__Host-csrf` and `csrf`)
    - `HttpOnly`, `Secure` (production), `SameSite=Strict`, `Path=/`, no `Domain`
  - Its HTTP handler is never mounted.
- **Only headers we build ourselves reach Better Auth:**
  - the session cookie and the user agent
  - `x-erp-client-ip`, set from Fastify's `request.ip`, which honours `TRUST_PROXY_HOPS`. Better Auth is told to read the IP only from that header.

  A client's own `X-Forwarded-For` never reaches it.
- **Sign-in** (`POST /api/c/:workspace/session`):
  - The route runs `auth.api.signInEmail` inside a sign-in context that holds the workspace's company.
  - Better Auth's `session.create.before` hook checks for an active membership, and stamps `companyId` and `lastSeenAt` on the new session.
  - With no sign-in context, or no active membership, the hook refuses, so a session without a company can't exist.
  - A refused membership gets the same 401 as a wrong password, after the same Argon2id work (AUTH-5). An unknown workspace gets 404, because step 1 shows that anyway.
  - A sign-in from a browser that already has a session deletes the old one once the new one has started, so a failed sign-in leaves it alone (one workspace per browser, assumption 4).
- **The sign-up link signs the new Owner in** (§6). `POST /api/signup/verify` creates the company, then starts the Owner's session through a small server-only Better Auth endpoint (`startVerifiedSession`), inside the same sign-in context, so the membership check and the company stamp still apply. The single-use link has proved the email, and the password was set with the form. If starting the session fails, the company still exists and the login page works.
- **The session guard** (`tenant.ts`) replaces the "401 for everything" placeholder for every non-public route. It:
  - reads the session with `auth.api.getSession`
  - loads the membership, then checks the workspace in the URL, the timeouts and the membership's status, as §7 lists
  - writes `lastSeenAt` at most once a minute
  - gives the route `request.identity` (user, role, workspace) and `request.company`, the company scope (`forCompany`)

  A session that fails a check is deleted when it's expired, idle or its membership is gone. A session for another workspace is refused but kept, because it's still valid in its own.
- **Account slowdown** (RATE-1, §13):
  - The `login_throttles` table counts failed sign-ins per email, by a keyed hash of the lowercased address, so unknown emails slow down the same way and nothing shows whether an account exists.
  - From the 5th failure, each further try is refused with 429 and `Retry-After` for 30 seconds, doubling each time, up to 15 minutes. A correct sign-in resets the count.
  - The 5th failure emails the account's owner, if the account exists. Rows are deleted 24 hours after the last failure.
  - Each try is counted as a failure when it starts, inside one locked transaction, and a correct password resets the count. So tries sent at the same moment, from many addresses, can't all get past it.
- **Step 1** (`GET /api/c/:workspace`) answers the workspace's name, or 404 for an unknown address. 30 per minute per IP.
- **"Forgot your workspace?"** (`POST /api/workspace-reminder`):
  - It always answers 202. If the address has active memberships, the email lists those workspaces.
  - 3 per hour per email and 10 per hour per IP.
- **The browser app** moves under `/c/<workspace>/`. `/` opens sign-in until the website exists (T24a).
  - A session gate checks the session when the app opens, on every page change and when the tab comes back into view.
  - A refused session goes to the login page. If this browser was signed in to that workspace, it says "Your session ended", and signing in again returns to the same page.
  - The browser keeps only the workspace address it last signed in to (`localStorage`), to know when to say that. The session cookie stays `HttpOnly`.

**Not in T19:** the 2FA step and the 2FA-setup-only gate come with T20, before any company route other than the session itself exists. The LOG-3 alert for 20 failed logins from one IP comes with T24.

| STRIDE | Abuse case | Defence | Test |
|---|---|---|---|
| Spoofing | Guessing passwords for one account | Argon2id; 10 tries per 15 minutes per IP; the account slowdown, counted before the password check; the owner is emailed | 11th try gets 429; 6th failure on one email gets 429 with `Retry-After`; 8 tries at once from 8 addresses get five 401s and three 429s; the email arrives |
| Spoofing | Stealing or reusing a session | Cookie flags (SES-1); idle and total limits by role (SES-2); logout deletes the session; one workspace per session | `Set-Cookie` flags; idle, total, logged-out and other-workspace sessions refused; a new session ID at every sign-in |
| Spoofing | A member of company A signing in to company B | The membership check inside session creation | A's correct password on B's workspace gets the wrong-password 401, and no session row exists |
| Spoofing | Someone else using the sign-up link to get the new Owner's session | The link works once, for 24 hours, and has 256 random bits. It's in the `#fragment`, so it's never in a log or a Referer. Posting it needs the CSRF token and the right Origin | A reused link gets 410 and starts no session |
| Elevation of privilege | Calling the passwordless session endpoint over HTTP | Better Auth's HTTP handler is never mounted, so only our verify route can call it | `POST /api/auth/erp/verified-session` gets 404 |
| Tampering | Forging the client IP Better Auth stores | Better Auth reads the IP only from a header the server sets | A sent `X-Forwarded-For` isn't stored |
| Tampering | Using a session after the membership is disabled | The guard checks the membership on every request | The next request gets 401, and the session is deleted |
| Information disclosure | Finding out whether an email has an account, or belongs to a workspace | One 401 for every failed sign-in; the reminder always answers 202; the slowdown counts unknown emails too | Known, unknown and non-member emails get identical answers |
| Information disclosure | Session IDs or passwords in logs | Security events carry the user ID and a masked email only (LOG-2) | Log scan finds no test password or session token |
| Denial of service | Locking someone out by failing on their email | A slowdown, not a lockout: a correct password still works after each wait | After the wait, the right password signs in |
| Elevation of privilege | A non-public route reached without a session | The guard covers every non-public route, from the route inventory | Every non-public route answers 401 without a session (AUTH-1) |

**Rules touched:** AUTH-1, AUTH-2, AUTH-3, AUTH-5, SES-1, SES-2, SES-3, TEN-1, RATE-1, LOG-1, LOG-2, INP-1, DB-6.

### As built in T19

- **Better Auth 1.7.30** (`auth.ts`) as designed above. Its HTTP handler isn't mounted: our routes call `auth.api`. A small server-only plugin adds `startVerifiedSession`, which only the sign-up link uses.
- **Tables** (migration `0002`):
  - `sessions`, with `company_id` and `last_seen_at`
  - `login_throttles`, keyed by an HMAC of the email
  - `verifications`. Better Auth's schema check needs it at startup, but nothing writes to it yet; password reset (T22) will.
- **Routes:**

  | Route | Access | Limit |
  |---|---|---|
  | `GET /api/c/:workspace` (step 1) | public | 30 a minute per IP |
  | `POST /api/workspace-reminder` | public | 10 an hour per IP, 3 an hour per email |
  | `POST /api/c/:workspace/session` (sign-in) | public | 10 per 15 minutes per IP, then the account slowdown |
  | `GET /api/c/:workspace/session` (who am I) | session | the general limit |
  | `DELETE /api/c/:workspace/session` (logout) | session | the general limit |

  `POST /api/signup/verify` now also starts the new Owner's session.
- **Found in the final review:** the first version checked the slowdown, verified the password, and only then counted the failure. Tries sent at the same moment from many addresses all passed the check, and two first failures at once could deadlock into a 500. Each try is now counted when it starts, under a row lock taken by an upsert. The test was written first and failed before the fix.
- **The per-email limit** on the reminder is `overLimitFor` in `security/rate-limit.ts`. `@fastify/rate-limit` runs only one limiter per request, so a second key needs its own counter. It uses the same `rate_limit_counters` table.
- **The session guard** (`tenant.ts`) uses the app's clock for every check, so tests can move time forward. Better Auth checks `expiresAt` against the real time as well, so tests start their clock at the real time.
- **The browser app:**
  - `/login` (step 1, which also takes a pasted link), `/login/forgot`, and `/c/<workspace>/login`
  - the shell under `/c/<workspace>/…`, behind the session gate
  - the account menu: name, email, role and company, and Sign out. If the server can't be reached to sign out, the page says the session may still be open.
  - after too many tries, the sign-in button counts down the server's `Retry-After`
  - `/` opens sign-in until the website (T24a); unknown addresses outside a workspace get a not-found page
  - all of it in English, Swedish, German and Arabic, with Arabic mirrored and addresses and emails kept left to right
- **Not in T19:**
  - the 2FA step and setup gate (T20)
  - the "Forgot your password?" link (T22). The account-exists and slowdown emails already point to the login page for it.
  - the LOG-3 alert (T24)
  - a password for `pnpm db:seed`'s demo people. The browser tests give them a test password in their own database.
- **Tests:** 1,466 unit and database tests and 75 browser tests. Deliberate breakages of the guard (workspace, idle, membership checks), the throttle (blocking, doubling, forgetting, and counting only after the password check) and the previous-session cleanup were each caught.

## 8. Two-factor authentication (T20)

- **Required for every role** (AUTH-4).
  - **First sign-in:** set up 2FA before anything else. That means an Owner after sign-up and an employee after accepting an invite.
  - **Setup:** a QR code and the secret as text (`otpauth://`), then one code to confirm. Then 10 backup codes, shown once, to save.
- **Backup codes** work once each. Regenerating them needs re-authentication and replaces the old set.
- **TOTP settings:**
  - 6 digits, a 30-second period, one period of leeway
  - Better Auth's per-account lockout on
  - the issuer is "ERP System", and the account label is the person's email
- **Re-authentication** (ADM-2): `POST /api/c/<workspace>/reauth` takes a TOTP or backup code and sets `reauthenticatedAt`.
  - The destructive Owner actions need it within the last 5 minutes:
    - changing a role
    - switching an account off
    - regenerating backup codes
  - Later modules add theirs: cancelling an invoice, deleting a person, and the export.
- **Lost 2FA device:** use a backup code. If those are gone too, another Owner resets that person's 2FA, after re-authenticating, and it's logged. If there's no other Owner, recovery is a manual step for the operator, and it's documented.

### T20: design and threat model (GEN-1)

Checked against the source of Better Auth 1.7.30's `twoFactor` plugin on 2026-12-10.

**What the plugin does, and what's our own:**
- **Used from the plugin:**
  - the TOTP check: constant-time, with one period of leeway
  - the backup-code check: a used code is removed with a compare-and-set
  - the pending sign-in step: a signed cookie plus a `verifications` row, for 10 minutes and 5 tries
  - the per-account lockout: 10 wrong codes in a row lock 2FA for 15 minutes
- **Our own code** (`two-factor.ts`): starting setup and making backup codes.
  - Why: the plugin's own endpoints for both ask for the password again, even a few seconds after sign-in, and the sign-up link has no password to give.
  - It writes the same row the plugin reads. The secret is 160 random bits, encrypted with Better Auth's own `symmetricEncrypt` and the auth key, as the plugin does.
  - The first code is still checked by the plugin.
- **Not used:** "trust this device" (every sign-in asks for a code), and codes by email or SMS.

**How it's built:**
- **Tables** (migration `0003`):
  - `two_factors`: one per person, with the encrypted secret and backup codes, `verified`, and the lockout's counter and `locked_until`
  - `users.two_factor_enabled`
  - `sessions.reauthenticated_at`
- **The 2FA cookie:**
  - named `__Host-erp_2fa` in production and `erp_2fa` locally
  - `HttpOnly`, `SameSite=Strict`, signed, for 10 minutes
  - it holds only the ID of the pending step
- **Backup codes:**
  - 10 codes of 10 lowercase letters and digits, about 52 bits each, shown as `abcde-12345`
  - stored as one list, AES-256-GCM-encrypted with a key derived for `backup-codes` (the AUTH-4 exception)
  - a used code is removed from the list
  - a typed code is matched without case, spaces or the dash
- **Access levels:** a new `two-factor-setup` level covers the routes someone may use before 2FA is on: who am I, logout and setup. Every `authenticated` and permission route now also needs 2FA on. Otherwise the guard answers 403 `TWO_FACTOR_REQUIRED` (ADM-2, AUTH-4).
- **Sign-in:**
  1. `POST /api/c/:workspace/session`: if the person has 2FA on, the plugin swaps the new session for a pending step. We answer 200 `{ next: 'two-factor' }` and set only the 2FA cookie. The browser's previous session stays until the code is right.
  2. `POST /api/c/:workspace/session/2fa` takes `{ method: 'totp' | 'backup-code', code }`. It runs in the same sign-in context, so the membership is checked again when the session starts.
     - Right code: the session starts as in T19.
     - Wrong code: 401 `INVALID_CODE`.
     - After 5 wrong codes, or 10 minutes, the step ends: 401 `TWO_FACTOR_EXPIRED`, and the browser asks for the password again.
     - While the account is locked: 429 with `Retry-After`.
     - 10 per 15 minutes per IP, as §13 says.
  3. If 2FA isn't set up yet, the session starts as in T19 but reaches only the setup routes.
- **Setup** (`two-factor-setup` routes):
  - `POST /api/c/:workspace/two-factor/setup` answers the `otpauth://` URI and the key as text. The URI has the issuer "ERP System", the email as its label, 6 digits and 30 seconds. Asking again replaces a key that isn't confirmed yet. If 2FA is already on: 409.
  - `POST /api/c/:workspace/two-factor/setup/confirm` takes one code. 2FA turns on, a new session replaces the old one (a new ID at the change of privilege), and the 10 backup codes are answered, once. Wrong code: 422.
- **Re-authentication** (ADM-2): `POST /api/c/:workspace/reauth` takes a TOTP or backup code and sets `reauthenticatedAt`. 10 per 15 minutes per session. A wrong code gets 422 and is logged.
- **New backup codes:** `POST /api/c/:workspace/two-factor/backup-codes` replaces the whole set. It works only within 5 minutes of re-authentication; otherwise 403 `REAUTH_REQUIRED`.
- **The sign-up link** refuses to start a session for anyone who already has 2FA on, so it can never skip the code.
- **Security events** (LOG-1):
  - new: `two_factor_enabled`, `two_factor_failed`, `two_factor_locked`, `reauthenticated`, `reauth_failed` and `backup_codes_regenerated`
  - `login_succeeded` gains `method`: `password`, `totp` or `backup-code`
  - no code or secret is ever logged (LOG-2)
- **The browser:**
  - The sign-in page gets a second step: the 6-digit code, or a backup code instead.
  - `/c/<workspace>/two-factor/setup`, outside the shell:
    - the QR code, drawn as SVG from the dot pattern `uqr` gives, so there's no inline script or style
    - the key as text
    - the first code
    - then the backup codes, to copy or download, with "I've saved them" before continuing
  - The session gate sends anyone without 2FA to setup.
  - "Two-step sign-in" in the account menu opens a page for new backup codes. It asks for a code first when re-authentication is due.
  - All of it in English, Swedish, German and Arabic.

**Not in T20:**
- **Another Owner resetting someone's lost 2FA:** this needs the members page (T21) and re-authentication on Owner actions (T23).
- **Refusing a TOTP code that was already used** within its 90 seconds. Better Auth doesn't remember used codes. It's under Deferred in app.md.
- **An email when 2FA locks:** with the LOG-3 alerts (T24).

| STRIDE | Abuse case | Defence | Test |
|---|---|---|---|
| Spoofing | Guessing the code once the password is known | 5 tries per step, then the password again; 10 wrong codes in a row lock 2FA for 15 minutes; 10 tries per 15 minutes per IP | The 6th code on one step gets `TWO_FACTOR_EXPIRED`; once locked, even the right code gets 429 |
| Spoofing | Skipping the code with the pending step's cookie | The pending step is a separate cookie that the guard never reads | The 2FA cookie alone gets 401 on every session route |
| Spoofing | Skipping the code with the sign-up link | The passwordless endpoint refuses anyone with 2FA on | No session starts, and nothing is set |
| Elevation of privilege | Using the app before 2FA is set up | The guard lets only `two-factor-setup` routes through | A session without 2FA gets 403 on every other route (the ADM-2 Done when) |
| Spoofing | A stolen session adding the attacker's own authenticator | Setup works only while 2FA is off, and turning it on replaces the session | Setup after 2FA is on gets 409 |
| Tampering | Using one backup code twice | A used code is removed under a compare-and-set | The second use gets 401 |
| Information disclosure | The TOTP secret or backup codes leaking from the database or the logs | The secret is encrypted with the auth key (XChaCha20-Poly1305); backup codes with their own AES-256-GCM key; neither is ever logged or sent again | The database holds neither in plain text; the log scan finds no code or key |
| Elevation of privilege | A destructive action from a session left open | Re-authentication within the last 5 minutes; 10 tries per 15 minutes per session | New backup codes without re-authentication get 403, and 5 minutes after it too |
| Denial of service | Locking someone's 2FA by guessing codes | Only possible with their password; the lock lasts 15 minutes | After the lock, the right code signs in |

**Rules touched:** AUTH-4, ADM-2, SES-1, SES-3, TEN-1, RATE-1, LOG-1, LOG-2, INP-1, INP-2, DB-3, DB-6, DEP-3.

### As built in T20

- **As designed above:** Better Auth's `twoFactor` plugin checks the codes and holds the pending step; our `two-factor.ts` starts setup and makes backup codes.
- **Routes:**

  | Route | Access | Limit |
  |---|---|---|
  | `POST /api/c/:workspace/session/2fa` | public, with the 2FA cookie | 10 per 15 minutes per IP; 5 tries per step; the account lockout |
  | `POST /api/c/:workspace/two-factor/setup` | session, before 2FA | the general limit |
  | `POST /api/c/:workspace/two-factor/setup/confirm` | session, before 2FA | the general limit |
  | `POST /api/c/:workspace/reauth` | session with 2FA | 10 per 15 minutes per session |
  | `POST /api/c/:workspace/two-factor/backup-codes` | session with 2FA, re-authenticated in the last 5 minutes | the general limit |

  Who am I and logout (`GET`, `HEAD` and `DELETE /api/c/:workspace/session`) are open before 2FA too, so setup can show who is signing in and offer Sign out.
- **Found while building:** when a browser sends a session cookie with the code, the plugin checks the code against that session's person, not the one signing in. A browser still signed in as someone else could have finished another person's sign-in with its own code. The 2FA step now sends Better Auth only the step cookie, and three tests catch the mistake.
- **The lockout** answers 429 with `Retry-After` taken from `locked_until`, and the browser counts it down.
- **The sweeps** (`tests/tenancy.db.test.ts`) cover the five new routes: A's session or A's sign-in step can't act in B. A new ADM-2 sweep signs in without 2FA and gets 403 `TWO_FACTOR_REQUIRED` on every route that needs a session, apart from the four listed as open before 2FA.
- **The browser app:**
  - **Sign-in** gets a second step on the same card, with the email shown: the code field (`one-time-code`, numeric keypad) and "Use a backup code instead". When the step ends, it returns to the password with a message.
  - **Setup** is at `/c/<workspace>/two-factor/setup`, behind the session gate but in the frame of the sign-in pages, not the app shell. It has two numbered steps: the QR code (an SVG path from `uqr`'s module pattern, always dark on white) with the key in groups of four and a copy button, then the first code. Next come the backup codes, with "Download as text" and "Copy codes". Continuing needs "I've saved these codes" ticked.
  - **The session gate** sends a session without 2FA to setup, and setup sends someone who already has 2FA on to the app.
  - **"Two-step sign-in"** in the account menu opens `/c/<workspace>/account/two-factor`, in the same frame. "Get new backup codes" asks for a code first when re-authentication is due, then shows the new set once.
  - **The sign-up link** now leads to setup.
  - **Languages:** all of it in English, Swedish, German and Arabic. The key, codes and email stay left to right in Arabic.
- **Found in the final review:** the plugin turns 2FA on for the person first and marks the key confirmed a moment later. A setup started in another tab between the two could have swapped the key that had just been confirmed. Setup now checks both, inside its row lock. The test was written first and failed before the fix.
- **Browser tests:** every demo person gets the same test 2FA key in the e2e database, so any test can work out the current code. A helper adds a new person without 2FA for the setup tests. If refusing a reused code is built later, these tests need a key per person.
- **Not in T20:** as listed above, plus a demo 2FA key for `pnpm db:seed` (it has no demo password either).
- **Tests:** 1,548 unit and database tests and 83 browser tests. Deliberate breakages were each caught: sending the session cookie to the code step, no 2FA guard, no re-authentication window, forwarding every cookie at the password step, and the sign-up link skipping 2FA.

### Other people's rows (fixed 2026-12-28)

**What went wrong.** Now and then someone with the right password and code was turned away, and got in on the second try. It was found by looking into two browser tests in GitHub's checks that failed once: one got a 401 for a right code, the other a 500 for a right password. Those logs didn't keep the server's error, so for these two runs the cause below is the likely one, not a proven one. Both deadlocks were reproduced on a local computer.
- Everyone who is signing in has rows in `verifications`. Some deletes looked through the whole table for one person's rows, or for old ones, and the database locks every row a delete passes over.
- When someone sent their code at that moment, each of the two held a row the other needed: a deadlock. The database then stops one of them.
- If it stopped the sign-in, Better Auth took the error for a step that had ended (401, "sign in again"), or the app answered 500.
- **What could set it off:** resetting a password or a member's 2FA, deleting a person or a company, Better Auth's own cleanup once a minute, and the slowdown's cleanup at every 50th sign-in. It could be in any other company. New sign-ups and reset links had the same kind of delete.

**The fix.**
- These deletes now read the keys first, which locks nothing, and then delete only those rows (`deleteOldRows`, as in the daily job).
- Better Auth's own cleanup is off (`verification.disableCleanup`). `sign-in-steps.ts` does the same work at the same times.
- A person's own waiting sign-ins end right after the commit of what ended them, not inside it. That also catches one that began while it ran. If the app stops in between, such a step lasts its 10 minutes at most and still needs the right code.
- Nothing changes in who can sign in, how, or how long anything is kept.

**Tests.** `other-people.db.test.ts` holds every row of someone in another company, as if they were signing in, and does each of these things for someone else. None may wait.

**For new code:** never delete by a condition that isn't on the person's own key in a table many people use at once. Use `deleteOldRows`.

### The Owner of a demo company (T24d, 2026-12-30)

- **They sign in without 2FA:** the approved AUTH-4 exception (security_Rules.md). `POST /api/demo` gives them their session, and there's no other way in: no password, and an address that can't receive email.
- **The guard** lets a session past the 2FA requirement only when the company is a demo and the person is its Owner. It ends the session when the demo's two hours are over.
- **Routes marked `notInDemo`** answer 403 `DEMO_COMPANY`: invitations and every change to 2FA. So does every action that needs a fresh code, because the exception covers signing in only.
- The design, the threat model and what was built are in SPEC-website §9.

## 9. Invitations and password reset (T21, T22)

**Invitations:**
- **Who and how:** the Owner invites an email with a role (Owner, Manager or Employee). Inviting someone as Owner needs re-authentication and sends an alert (LOG-3).
- **The link:** lasts 7 days and works once. A new invite to the same email in the same company cancels the old one. The Owner can see, resend and revoke pending invites.
- **Opening the link** shows the company, the role and the email it was sent to.
  - **New person:** they set their name and a password (AUTH-3), then set up 2FA.
  - **An address that already has an account** can't join, because an account belongs to one company (T23a). The page says so and asks for an invitation to another address, naming no other company.
  - The email must match the invitation either way.
- **The Owner can later** change a role or switch an account off. Switching off signs the person out of that company everywhere. They can be switched on again.
- **The last Owner** can't be demoted or switched off.

**Password reset** (AUTH-6):
- `POST /api/password-reset` takes an email and always answers "Check your email".
  - 3 per hour per email and 10 per hour per IP.
  - The link has a 32-byte token, stored as a SHA-256 hash. It lasts 30 minutes and works once, and a new request cancels older links.
- `POST /api/password-reset/complete` sets the new password (AUTH-3), deletes every session of that person in every workspace, and emails them that the password changed.
- **2FA still applies** at the next sign-in.

**Email:**
- **Sending:** Nodemailer over SMTP: Mailpit in development and the Hostinger mailbox in production. Tests use Nodemailer's JSON transport.
- **Language:** emails go out in the person's language, or the browser's when the account doesn't exist yet.
- **No tracking:** no pixels or tracked links.

### T21: design and threat model (GEN-1)

Written 2026-12-10, before any T21 code, against the code T18–T20 built.

**What T21 builds, and what waits:**
- **Built:** inviting by email with a role, the invitation link for new and existing accounts, the members page, changing a role, and switching an account off and on again.
- **Waits:**
  - another Owner resetting someone's lost 2FA, and the full permission matrix and route sweep (T23)
  - the LOG-3 email when an Owner role is granted or removed (T24). T21 logs the event now.

**Who may do it:**
- A new permission, `members:manage`, held only by the Owner. It's the first entry of the matrix in `src/shared/identity/permissions.ts` (§10). T23 adds the rest.
- The access guard now grants a permission the role holds, instead of answering 403 to every permission. A refused permission is logged as `access_denied` (LOG-1).
- Every members route needs a session with 2FA on (ADM-2). That's already true of every permission route since T20.
- **Re-authentication within the last 5 minutes** (ADM-2, §8) is needed to:
  - invite someone as Owner, or resend an Owner's invitation
  - change a role
  - switch an account off or on

  Switching on is added to §8's list: it gives access back, so it's treated like granting a role.

**How it's built:**
- **Table** (migration `0004`): `invitations`, as §5 lists, plus `language` (the email's language, for resends) and `createdAt`. The token is stored only as its SHA-256 hash.
- **The Owner's routes** (`members:manage`):

  | Route | Does |
  |---|---|
  | `GET /api/c/:workspace/members` | The members (name, email, role, status, whether 2FA is on) and the invitations not yet used or revoked, expired ones included |
  | `POST /api/c/:workspace/invitations` | Invites an email with a role. 409 `ALREADY_MEMBER` if that person is already a member, active or switched off. A pending invitation to the same email is revoked |
  | `POST /api/c/:workspace/invitations/:id/resend` | A new link and 7 more days. The old link stops working |
  | `DELETE /api/c/:workspace/invitations/:id` | Revokes it |
  | `POST /api/c/:workspace/members/:id/role` | Changes the role |
  | `POST /api/c/:workspace/members/:id/status` | Switches the account off or on |

  - Invitations and resends: 20 per hour per company, so a company can't use the app to send bulk email (RATE-1, `overLimitFor`).
  - Nobody can change their own role or switch themselves off: 403 `CANNOT_CHANGE_OWN` (ADM-3).
  - **The last active Owner** can't be demoted or switched off. The person acting must be an active Owner, and can't change their own membership, so another active Owner always remains. The change re-checks the person acting under a lock on the company's Owner rows, so two Owners demoting each other at the same moment can't leave none: the second is refused.
  - A role change or switching off deletes that person's sessions in this company (SES-2). The guard also reads the membership on every request, so the change applies at once either way.
  - A member or invitation of another company answers 404 (TEN-1). All of it goes through the company scope.
- **The link** is `/invite#<token>`: the token is in the fragment, as for sign-up.
  - `POST /api/invitations/lookup` takes the token and answers the company, the role, the email, who sent it, and whether that email already has an account. Otherwise 410 `LINK_INVALID`.
  - Only the email's owner has the link, so saying whether the email has an account tells nobody else anything (AUTH-5).
- **A new person:** `POST /api/invitations/accept` takes the token, their name and a password.
  - The password follows AUTH-3, as at sign-up.
  - One transaction creates the person, their password and the membership, and uses up the invitation. The email counts as verified: the link was sent to it.
  - They're signed in (as after sign-up) and go straight to 2FA setup.
  - If the email has gained an account since the lookup: 409 `ACCOUNT_EXISTS`, and the page asks them to sign in instead.
- **An existing account:** they sign in to the inviting workspace with their own password, then their code, on the invitation page. The sign-in and code routes take the invitation token as an extra field. *Removed in T23a: an account belongs to one company.*
  - The token is checked first: an invalid one gets 410 `LINK_INVALID`.
  - Better Auth's session hook lets the session start without a membership only when the invitation is valid, for this company, for this person's email, and they have no membership there yet (a switched-off member stays switched off).
  - Once the real session has started (after the code, when 2FA is on), the route uses up the invitation and adds the membership in one transaction. If that fails, the new session is deleted and the answer is 410.
  - A session that started without a membership is refused by the guard anyway, so nothing can use the gap.
  - Everything else about sign-in stays: the rate limits, the account slowdown, the generic 401, the 2FA step and its lockout.
- **Using up an invitation** is a compare-and-set: it must still be unused, not revoked and not expired. Two tabs accepting at once get one membership.
- **Lookup and accept:** 10 per 15 minutes per IP each, like the sign-up link.
- **The email** goes out in the language the Owner was using. It names the company, who invited them and the role. The subject has nothing anyone typed in it.
- **Retention:** creating an invitation deletes that company's invitations used, revoked or expired more than 30 days ago (§5).
- **Security events** (LOG-1): `invitation_sent`, `invitation_resent`, `invitation_revoked`, `invitation_accepted`, `invitation_link_invalid`, `role_changed`, `member_disabled`, `member_enabled` and `access_denied`. Emails are masked, and no token is logged (LOG-2).
- **The browser:**
  - `/invite`: the invitation, then either name and password, or the person's own password and code. Outside the shell, in the frame of the sign-in pages.
  - `/c/<workspace>/settings/members`, in the shell: invite someone, the members with their role and status, and the pending invitations. Destructive actions ask for a code first when re-authentication is due.
  - "Members" in the account menu, for the Owner.
  - All of it in English, Swedish, German and Arabic.

| STRIDE | Abuse case | Defence | Test |
|---|---|---|---|
| Spoofing | Using someone else's invitation link | 32 random bytes, stored hashed, 7 days, single use; a new invite or a resend cancels the old link; the account's email must match | Used, expired, revoked and replaced links get 410; another account's password with a valid link gets the generic 401 |
| Spoofing | Joining with only the password of an account that has 2FA | The membership is added only once the real session starts, after the code | After the password step alone, no membership exists |
| Tampering | Accepting one invitation twice, or in two tabs | Compare-and-set on the invitation, unique membership per company and person | Two accepts at once give one membership and one 410 |
| Elevation of privilege | A Manager or Employee managing members | `members:manage` is the Owner's only; deny by default | Every members route answers 403 to a Manager and an Employee, and 401 with no session |
| Elevation of privilege | An Owner's session left open used to add an Owner or change roles | Re-authentication within 5 minutes for Owner invites, role changes and switching on or off | Without it: 403 `REAUTH_REQUIRED`, and nothing changes |
| Elevation of privilege | Promoting yourself, or a company left with no Owner | No change to your own membership; the person acting is re-checked as an active Owner under a lock | 403 `CANNOT_CHANGE_OWN`; two Owners demoting each other at once leave exactly one |
| Elevation of privilege | A switched-off or demoted person still using their session | Their sessions in this company are deleted; the guard reads the membership on every request | Their next request gets 401 |
| Elevation of privilege | A switched-off member rejoining through an old or new invitation | Inviting a member, active or not, is refused; the session hook refuses an invitation where a membership exists | 409 `ALREADY_MEMBER`; a link sent before switching off gets the generic 401 |
| Tampering | Acting on another company's members or invitations | The company scope; the workspace comes from the session | TEN-1 sweep: 404 by ID, and A's session refused in B |
| Information disclosure | Learning who has an account through invitations | Only the link holder sees whether the email has an account; the Owner sees only "already a member" of their own company | Lookup needs a valid token; inviting a stranger with an account answers like any new invitation |
| Repudiation | "I didn't change that role" | Every invite, revoke, role change and switch is logged with who did it (T24 makes the log tamper-proof) | Each action writes its event, with a masked email |
| Denial of service | Sending bulk email through invitations | 20 invitations and resends per hour per company; the general limit | The 21st gets 429 with `Retry-After` |

**Rules touched:** ADM-1, ADM-2, ADM-3, AUTH-3, AUTH-5, AUTH-6 (single-use tokens), SES-2, SES-3, TEN-1, RATE-1, LOG-1, LOG-2, INP-1, INP-2, DB-5, DB-6.

### As built in T21

- **As designed above.** The routes, limits, events and pages are the ones listed there.
- **Files:**
  - `invitations.ts` (create, resend, revoke, look up, accept, claim)
  - `members.ts` (the list, and role and status changes)
  - `members-routes.ts` and `invitation-routes.ts`
  - `reauth.ts`: the 5-minute check, now shared with the backup-codes route
  - `permissions.ts` (shared): `can(role, permission)`
- **The access guard** takes an `authorize` function from the identity module and lets a permission route through only when the session's role holds it. Unknown permissions are held by nobody.
- **Found while building:** MariaDB's snapshot check refuses an update to a row that another transaction changed after this one first read anything. With a read first, the second of two accepts at once got a 500 instead of a 410. Using up the invitation is now the first statement in its transaction, and the "does this email have an account" check runs before it. The two-at-once tests were stable over repeated runs.
- **The last Owner:** there's no separate "last Owner" refusal. The person acting must be an active Owner, re-checked under a lock on the Owner rows, and can't change their own membership, so another active Owner always remains. Two Owners demoting each other at once leave exactly one.
- **The browser app:**
  - **`/invite`** strips the token from the address bar, looks the invitation up, and shows who invited whom and as what.
    - Someone new chooses a name and a password, and goes on to 2FA setup.
    - Someone with an account signs in with it: the password, then the code.
    - If an account appears in the meantime, the page switches to signing in.
  - **`/c/<workspace>/settings/members`**, in the shell under Settings: the invite form, the people and the open invitations.
    - Role changes and switching off are in menus, not a native select. A select sends a change for every arrow key pressed on it.
    - When the server asks for re-authentication, a code prompt appears above, then the action runs by itself.
    - Focus returns to the menu's button, or moves to the message when the row has gone.
    - Messages are kept as what happened, so they follow a language change.
  - **"Members"** in the account menu, for the Owner only. Anyone else opening the page sees that only an Owner manages members.
  - **Languages:** all of it in English, Swedish, German and Arabic, with emails, addresses and keys left to right in Arabic. On a phone each detail of a row gets its own line.
- **Browser tests** (`e2e/members.spec.ts`):
  - an Owner invites someone new, who joins, sets up 2FA, and the link then stops working
  - someone with an account in another company joins with their password and code
  - switching an account off ends that person's open session, after a fresh code
  - a Manager is refused
  - `freshPerson` can now add a person to the other workspace, with 2FA.
- **Not in T21:** another Owner resetting someone's lost 2FA, and the full permission matrix and route sweep (T23). The LOG-3 email when an Owner role is granted or removed (T24). Refusing a reused TOTP code stays deferred (app.md §13).
- **Tests:** 1,622 unit and database tests and 87 browser tests. Twelve deliberate breakages were each caught:
  - the guard granting every permission, and `can()` ignoring the role
  - no re-authentication
  - accept, claim and lookup ignoring a used, revoked or expired link
  - the claim ignoring the email
  - the person acting not re-checked as an Owner
  - changing your own membership
  - sessions kept after a role change
  - joining ignoring the email or an existing membership

  Two of them (the claim's own checks) first survived, because sign-in checks the link before the claim. Direct tests of the claim now cover them.

### T22: design and threat model (GEN-1)

Written 2026-12-11, before any T22 code, against the code T18–T21 built.

**What T22 builds:** "Forgot your password?" on the sign-in page, the email with the link, the page that sets the new password, and the email saying it changed. The rules are AUTH-6's: 32 random bytes, a SHA-256 hash, 30 minutes, single use, a new request cancels older links, every session ends, and a notification.

**Accounts, not workspaces:** a person's password belongs to them, not to a company (§2, assumption 1). So the reset is for the account, and it ends their sessions in every workspace.

**How it's built:**
- **Table** (migration `0005`): `password_reset_tokens` with `id`, `userId`, `tokenHash` (unique), `expiresAt` and `createdAt`.
  - A link is deleted when it's used, which is what makes it single use. So §5's `usedAt` isn't needed, and nothing is kept once it's done its job (DB-5).
  - Each new request deletes that person's older links and every expired link.
- **Routes**, all public and outside the workspace path. The global CSRF and Origin checks apply (SES-3).

  | Route | Does | Limit |
  |---|---|---|
  | `POST /api/password-reset` | Takes an email and the page's language. Always `202 { status: 'check-email' }` | 10 an hour per IP, 3 an hour per email (§13) |
  | `POST /api/password-reset/lookup` | Takes the token. Answers the account's email, or 410 `LINK_INVALID` | 10 per 15 minutes per IP |
  | `POST /api/password-reset/complete` | Takes the token, the new password and the page's language. Sets the password and answers the person's active workspaces, or 410 or 422 | 10 per 15 minutes per IP |

  The lookup lets the page show whose password is being changed, and give password managers the email, so they update the right entry. Only the email's owner has the link, so it tells nobody else anything (as for invitations, AUTH-5).
- **Asking for a link:**
  - The answer is always the same, and the response does the same work for every email: the rate limits and one read of `users`.
  - For an email with an account, the link is made and the email sent after the answer, as an email already is. So neither the answer nor its timing shows whether the account exists (AUTH-5).
  - Making a link locks the person's row first, so two requests at once leave one working link.
  - An email without an account gets nothing, as with "Forgot your workspace?".
- **Setting the new password:**
  - The password follows AUTH-3, checked against the person's name and email.
  - It's hashed with Argon2id before the transaction starts, so no lock waits for it.
  - One transaction deletes the link first (a compare-and-set: still there and not expired), then sets the password, and deletes:
    - every session of the person, in every workspace (SES-2)
    - their other reset links
  - Right after it, any sign-in of theirs waiting for its 2FA code ends. Until 2026-12-28 that was in the transaction (§8, "Other people's rows").
  - Two tabs using the link at once get one change and one 410.
- **After the change:**
  - The login slowdown for that email is cleared. The person who reset their password is often the one who was slowed down, and the new password is unknown to anyone else.
  - An email in the page's language says the password was changed and every session ended, and what to do if it wasn't them (AUTH-6).
  - Nobody is signed in by the reset: 2FA still applies at the next sign-in, so a reset with only access to the mailbox doesn't open the account.
- **Security events** (LOG-1): `password_reset_requested`, `password_reset_completed` (with how many sessions ended) and `password_reset_link_invalid`. Emails are masked, and no token or password is logged (LOG-2).
- **Emails:** in English, Swedish, German and Arabic, with nothing anyone typed in the subject. No tracking.
- **The browser:**
  - **"Forgot your password?"** on `/c/<workspace>/login` opens `/login/reset`, beside "Forgot your workspace?" at `/login/forgot`. It asks for the email, then says "Check your email", and its back link returns to that workspace's sign-in.
  - **`/password-reset#<token>`**, in the frame of the sign-in pages. The token leaves the address bar at once. The page shows the email and asks for the new password. Afterwards it says every session has ended, and offers sign-in for each of the person's workspaces. *From T23a, that's their one workspace.*
  - A used, expired or replaced link says so and offers a new one.
  - All of it in English, Swedish, German and Arabic.

| STRIDE | Abuse case | Defence | Test |
|---|---|---|---|
| Spoofing | Using someone else's reset link | 32 random bytes, stored hashed, 30 minutes, single use; a new request cancels older links; the token is in the `#fragment`, never in a URL or log | A used link, one older than 30 minutes and one replaced by a newer request all get 410 |
| Spoofing | Taking over an account with only its mailbox | 2FA still applies at sign-in; the reset signs nobody in; the person is told by email | After a reset, sign-in asks for the code |
| Spoofing | Staying in with a session or code step opened with the old password | Every session in every workspace and every waiting code step are deleted | Old sessions in two workspaces get 401; the old step gets `TWO_FACTOR_EXPIRED` |
| Tampering | Using one link twice, or in two tabs | Delete-first compare-and-set | Two at once: one 200, one 410, one password change |
| Elevation of privilege | A weak new password | AUTH-3: length, the breached list, the person's name and email | 422 for each |
| Information disclosure | Finding out who has an account through the form | One answer and the same work for every email; the link is made after the answer | Known and unknown emails get identical answers, and only the known one gets an email |
| Information disclosure | The token or password in logs | Token in the request body only; events carry the user ID and a masked email | Log scan finds neither |
| Denial of service | Flooding someone's inbox, or guessing tokens | 3 an hour per email and 10 an hour per IP; lookup and complete 10 per 15 minutes per IP; 256-bit tokens | The 4th request for one email gets 429 with `Retry-After` |
| Repudiation | "I didn't change my password" | Every request and change is logged; the person is emailed | Each step writes its event |

**Rules touched:** AUTH-2, AUTH-3, AUTH-5, AUTH-6, SES-2, SES-3, RATE-1, LOG-1, LOG-2, INP-1, INP-2, DB-5, DB-6.

### As built in T22

- **As designed above.** The routes, limits, events and pages are the ones listed there.
- **Files:**
  - `password-reset.ts`: making a link, looking it up, and setting the new password
  - `password-reset-routes.ts`
  - `delivery.ts`: work after the answer, tracked like the emails
  - `shared/identity/password-reset.ts`: the request shapes
  - pages: `PasswordResetRequestPage` (`/login/reset`) and `PasswordResetPage` (`/password-reset`)
- **Found while building:**
  - **Links made at the same moment:** without the lock on the person's row, overlapping requests deadlocked, and some never sent their email. A test makes five links at once and needs all five to succeed and one to remain. The API test alone hadn't overlapped closely enough to notice.
  - **Clearing the slowdown is a convenience,** so a failure there is logged and doesn't turn a finished reset into an error.
  - **Long company names wrapped** the "Sign in to …" button on the finished page, with no room above and below. The sign-in pages' primary button now keeps room and centres a wrapped label. A one-line button stays 44px tall. The invitation page's "Join …" button gets the same fix.
- **The browser app:**
  - "Forgot your password?" sits first under the sign-in form.
  - The request page uses the workspace reminder's messages for too many requests and failures.
  - The finished page offers one "Sign in to …" button for one workspace, a list for several, and "Go to sign-in" for none. It also forgets that this browser was signed in, so the login page doesn't say the session ended.
- **Browser test** (`e2e/password-reset.spec.ts`): from "Forgot your password?", through the email and a refused short password, to the new password. Then a second browser's session has ended, and signing in takes the new password and the code. The used link then says it doesn't work.
- **Tests:** 1,667 unit and database tests and 88 browser tests. Thirteen deliberate breakages were tried, and twelve were caught:
  - the lookup ignoring expiry, and the link used twice at once
  - a new request keeping older links, and no lock on the person
  - sessions, the waiting code step or other links kept
  - no password policy, or one ignoring the person
  - the slowdown not cleared, no email that the password changed, and a per-email limit too high

  The one that survived is the expiry check inside the change. The lookup a moment before uses the same time, so it can't fail on its own; it stays as a backstop.

## 10. Roles and permissions (T23)

- **The matrix** from app.md §5 becomes code in `src/shared/identity/permissions.ts`, so the menu and the server use the same table.
- **Permission names** follow `area:action`, such as `customers:read` and `invoices:cancel`.
- **Every route** declares `config.access` (SPEC-platform §5.2): `public`, `authenticated` or a permission. The guard checks the role.
- **Record-level rules** live in each module's service and are tested there:
  - an Employee's own tasks and expenses
  - a Manager's team
- **Owner routes** (users and roles, the security log, company settings) form the admin area:
  - one guard checks the Owner role and completed MFA (ADM-2)
  - they carry `X-Robots-Tag: noindex`
- **Nobody can change their own role** through the API (ADM-3). Every change is logged and alerts the company's Owners.
- **The test sweep** walks every registered route and checks:
  - 401 with no session
  - 403 for each role without the permission
  - 404 for another company's records (TEN-1)

### T23: design and threat model (GEN-1)

**The matrix as code** (`src/shared/identity/permissions.ts`):
- Each permission says, for each role that holds it, how far it reaches: `all`, `team` (a Manager's team) or `own` (the person's own records). A role that isn't listed doesn't hold it.
- The guard only asks whether the role holds the permission. Each module's service asks how far it reaches (`reachOf`) and filters its records. That's the record-level rule of ADM-1, tested in that module.
- Later module specs may split a permission into finer ones, but they keep the reach the matrix gives each role.

| app.md §5 row | Permissions | Owner | Manager | Employee |
|---|---|---|---|---|
| Company settings, users and roles | `company:manage`, `members:manage` | all | | |
| Customers | `customers:read`, `customers:note` | all | all | all |
| | `customers:manage` (add, edit, archive) | all | all | |
| Projects and tasks | `tasks:read`, `tasks:write` | all | all | own |
| | `projects:manage` (create, change and archive projects, T38) | all | all | |
| Quotes and invoices | `sales:read`, `sales:write` (create, send, mark paid) | all | all | |
| Cancel an issued invoice | `invoices:cancel` | all | | |
| Expenses | `expenses:read`, `expenses:write` | all | all | own |
| | `expenses:approve` (approve, reject, cancel and mark as paid back, T50). A Manager can't for what they paid themselves | all | all | |
| Finance overview and reports | `finance:read` | all | all | |
| Calendar | `calendar:read` | all | all | all |
| | `calendar:write` | all | all | own |
| Employee profiles | `staff:read` | all | team | own |
| | `staff:manage` (change anyone's, T34) | all | | |
| Leave | `leave:request` | own | own | own |
| | `leave:approve` | all | team | |
| Security log, data export, deletion | `security-log:read`, `privacy:export`, `privacy:delete` | all | | |

**The guard** stays as built: every route declares `config.access`, and the access guard checks it.
- The task list's `requireAuth` and `requirePermission` are the `authenticated` access and a permission access.
- Every route that needs a session also needs 2FA on (T20), so the Owner's admin routes need the Owner's permission and completed MFA from one guard (ADM-2).
- Re-authentication stays in the routes that need it, since some need it only sometimes (inviting an Owner).

**The menu** uses the same matrix:
- A page the role can't open isn't in the menu.
  - Employees don't see Quotes, Invoices or Reports.
  - Managers and Employees don't see Settings.
- Opened by its address, such a page says the role can't use it. The server still refuses every request on its own.
- "Members" in the account menu follows `members:manage`.

**Not indexed (ADM-2):** every API answer and every page under `/c/`, which holds the admin pages, carry `X-Robots-Tag: noindex`.

**Resetting a member's lost 2FA (moved here from T21).** `POST /api/c/:workspace/members/:id/two-factor-reset` with `{ language }`, needing `members:manage`.
1. **404** if there's no such member in this company.
2. **A code** from the last 5 minutes (ADM-2).
3. **One transaction**, with the company's active Owners and the member's row locked:
   - the person acting must still be an active Owner (403)
   - not their own (403 `CANNOT_CHANGE_OWN`): they can make new backup codes themselves
   - the account must belong to no other company (409 `OTHER_WORKSPACES`). The owner's decision: an Owner resets only their own company's members. *Removed in T23a: the unique key on `memberships.user_id` guarantees it.*
   - 2FA must be on (409 `TWO_FACTOR_OFF`)
   - Then it deletes the key and backup codes, turns 2FA off, and ends all of the person's sessions. Right after it, any sign-in of theirs waiting for its code ends too.
4. **The person is emailed** in the language sent: who reset it, that they'll set it up again at their next sign-in, and a password reset link in case it wasn't them.
5. **Logged** as `two_factor_reset`, with the Owner, the member and the company.

At their next sign-in, the person sets up 2FA again, as on their first sign-in (T20).

**Operator recovery:** for when there's no other Owner, or the account belongs to another company. Until the operator console (T61), it's a documented manual step ("As built in T23").

| STRIDE | Abuse case | Defence | Test |
|---|---|---|---|
| Elevation of privilege | An Employee or Manager calls an Owner route, or a route their role doesn't hold | The access guard checks the matrix on every request, deny by default | The sweep: every permission route, every role without it gets 403 and an `access_denied` event |
| Elevation of privilege | A new route without a permission, or with a misspelt one | The app won't start without `config.access`; nobody holds a permission missing from the matrix | The sweep: every route's permission is in the matrix |
| Elevation of privilege | Changing one's own role | The admin routes need `members:manage`, and an Owner can't change their own membership | Each role tries its own role change: 403 |
| Elevation of privilege | Trusting the hidden menu | The server checks every request on its own | The sweep calls the routes directly |
| Spoofing | Someone with a member's password talks an Owner into resetting that member's 2FA | A code first; the page tells the Owner to confirm who's asking in person or by phone; the person is emailed; every session ends | Reset needs a recent code; the email arrives; the sessions end |
| Spoofing | An Owner weakens the sign-in of an account that also opens another company | Only accounts in this company alone (409); from T23a, the database allows no other kind | From T23a: the database refuses a second membership (`members.db.test.ts`) |
| Tampering | Company B's member ID on company A's workspace | The company scope | The TEN-1 sweep: 404, B's member keeps 2FA |
| Repudiation | "I didn't reset that" | `two_factor_reset` logged with the Owner and the member | The event is logged |
| Information disclosure | Admin pages or answers in search results | `X-Robots-Tag: noindex` | Every API route and a `/c/` page carry it |
| Information disclosure | The 409 tells an Owner the account opens another company | Not which one. Accepted: the owner expects accounts to belong to one company | |
| Denial of service | An Owner resets someone's 2FA again and again | It only means setting it up again; an Owner can already switch the person off. Every reset is logged and emailed | |

**Rules touched:** ADM-1, ADM-2, ADM-3, AUTH-4, SES-2, LOG-1, LOG-2, INP-1, TEN-1.

### As built in T23

- **As designed above.** The matrix, the route, its order of checks, the email and the event are the ones listed there.
- **Files:**
  - `shared/identity/permissions.ts`: the matrix, `can` and `reachOf`
  - `members.ts` and `members-routes.ts`: resetting a member's 2FA
  - `security/headers.ts`: `X-Robots-Tag`
  - the menu (`nav.ts`, `Sidebar.tsx`), the page a role can't open (`ModuleGate.tsx`), "Members" in the account menu, and the reset on the members page
- **Found while building:**
  - **The guard's refusals didn't say who was refused,** only the permission. Once the session check knows who is signed in, every security event logged after it now has their user and company (`setSecurityActor`), the guard's `access_denied` included (LOG-1).
  - **Two Owners resetting each other at once:** only one reset happens. The lock on the company's Owners makes them take turns, and the second then finds their own 2FA gone. A test runs both at once.
- **The tests:**
  - `tests/access.db.test.ts` walks every route the app has, so new routes are checked without being listed:
    - every permission route, for every role
    - the admin routes against a logged-out request, a Manager, an Employee and an Owner without 2FA, with `noindex`
    - each role trying to change their own role, status and 2FA
    - the five destructive actions without a code
  - `two-factor-reset.db.test.ts` (19 tests) covers the reset itself.
  - The TEN-1 sweep covers the new route.
  - `tests/setup/identity-app.ts` is a test helper for the app with identity, used by both new files. Its password is random for each run, so no password sits in the code.
- **Browser tests:**
  - `e2e/permissions.spec.ts`: the menu for each role, and the page an Employee can't open
  - the reset in `e2e/members.spec.ts`: the question, Cancel back to the menu, a fresh code, the email, and the person's next sign-in going to setup
- **Checks:** 1,759 unit and database tests and 92 browser tests pass. Seventeen deliberate breakages were tried, and sixteen were caught. The one that survived is the lock on the two people's rows: the Owners' lock already makes resets take turns. It stays so the person's row is changed after a locking read, as MariaDB's snapshot check needs.

**Operator recovery (until the operator console, T61).** For an Owner with no other Owner:
1. **Check it's really them.** The request must come from the account's own email address. For a company with other people, also confirm with someone else in it, by phone.
2. **Reset it in one transaction** on the database, for that user's ID:
   - delete their row in `two_factors`
   - set `users.two_factor_enabled` to false
   - delete their rows in `sessions`
   - delete their rows in `verifications` whose identifier starts with `2fa-` and whose value is their ID
3. **Email the person** that it was reset, as the app's own email says.
4. **Record it.** Until T24's security log, note the date, the account and who asked in the operator's own record.


## 11. Security log and alerts (T24)

**Events:** every LOG-1 event goes to `security_events` and to the app log. That covers:
- login success and failure, and MFA failure
- lockouts and rate-limit hits
- password reset requested and used
- invitations, role changes and accounts switched on or off
- re-authentication
- CSRF and origin failures, and 403s

**Contents (LOG-2):**
- emails are masked
- there are no tokens, passwords, codes or session IDs
- `details` holds only allowlisted keys

**Who sees it:** the Owner sees their company's events at `/c/<workspace>/settings/security-log`, filtered by person, event and date. Events from before sign-in, which have no company, are stored too, and only the operator reads them, through the database, until the operator console (T61).
- *Until 2026-12-11 this read: events from before sign-in are only in the app log. Hostinger's app log is wiped by every deploy, so they couldn't be kept for 90 days there ("T24: design").*

**Protection (LOG-4):**
- Database triggers refuse every update of `security_events`, and every delete of an event younger than 90 days, whichever user asks (the owner's decision, 2026-12-11).
- The app deletes events older than 90 days itself, which the trigger allows, so no separate job user is needed.
- A test proves an update or delete from the app fails.
- *Until 2026-12-11 this read: the app's database user can only insert and read `security_events`, enforced by SQL grants, and a separate job user deletes events after 90 days. Hostinger gives each database one user with full rights, so that couldn't work there.*

**Alerts by email (LOG-3):**

| When | Who gets it |
|---|---|
| An Owner role is granted or removed | the company's Owners |
| 5 failed sign-ins on one account | that person (RATE-1) |
| An Owner signs in from a new device (a long-lived, random device cookie with no personal data) | that Owner |
| One IP has 20 or more failed logins in 5 minutes | the operator (`OPS_ALERT_EMAIL`) |
| 5xx errors spike | the operator |
| An Owner signs in from a new country | depends on Open question 5 |

### T24: design and threat model (GEN-1)

**The owner's decisions (2026-12-11):**
- **The lock (LOG-4):** database triggers, not grants and a job user, because Hostinger gives each database one user with full rights.
- **The country data (Open question 5):** DB-IP's free country database, downloaded once a quarter and committed as a compact file made by our own script. The owner approved the download and its CC BY 4.0 terms.

**Built in three parts,** each with its tests and its own commits:
1. the stored log: the table, redaction, the lock, the 90-day cleanup, and the LOG-1 events still missing
2. the Owner's page
3. the alerts, with new-device and new-country sign-ins

**1. The stored log**
- **Every security event is stored,** as well as written to the app log. That includes events before sign-in, which have no company, because Hostinger's app log is wiped by every deploy and can't keep them for 90 days. Only the operator can read those, through the database, until the operator console (T61). Owners see only their company's events.
- **The table** (migration 0007): `id` (a random UUID like every other table's, so no ID can be guessed (TEN-1); newest first is by `created_at`, then `id`), `created_at` (UTC), `event`, `outcome`, `company_id`, `user_id` (who acted), `target_user_id` (whom it was about, such as the member whose role changed), `ip`, `user_agent` (200 characters at most), `request_id`, `method`, `path` (no query string) and `details`.
  - **No foreign keys.** An event outlives the company, person or session it names, and InnoDB's cascading deletes skip triggers, so they would get round the lock.
- **Stored before the answer.** The answer waits for its events to be written, so a client never sees an outcome whose event is missing. If the database refuses, the app log keeps the line with an error, and the answer still goes out.
- **Floods:** `rate_limit_exceeded`, `csrf_rejected`, `origin_rejected`, `access_denied`, `session_refused` and `reauth_required` store at most one event per IP, person and minute. The app log keeps every line.
- **Redaction (LOG-2):**
  - `details` keys come from one allowlist in code. The type refuses other keys, and the writer drops any that get through.
  - `email` is masked again, whatever it held. Text is cut at 100 characters.
  - User and company IDs go to their own columns, never to `details`.
  - The same filter applies to the app log line.
- **The lock (LOG-4):**
  - A trigger refuses every `UPDATE`.
  - A second trigger refuses every `DELETE` of an event younger than 90 days.
  - The app's database user has no `TRIGGER` or `DROP` right locally and in CI, so it can't remove them or `TRUNCATE` the table. The migration user gets `TRIGGER`.
  - **On Hostinger** the one user could drop the triggers. So there the lock stops the app's own code and injected SQL (one statement per query, INP-3), but not someone with the hosting account. That goes with DB-1's open Hostinger decision. Creating triggers there may also need a right Hostinger doesn't give when binary logging is on, which is checked when the production database is created.
- **The 90-day cleanup** runs in the daily job since T30 (SPEC-privacy §10). Until then it ran when the app started and every 6 hours.
- **New LOG-1 events:**
  - `validation_failed_repeatedly`: 20 rejected inputs (422) from one IP within 5 minutes, logged once per IP and window
  - `rate_limit_exceeded` now says which limit was hit
  - rejected uploads and webhook signature failures come with the modules that add uploads and webhooks

**2. The Owner's page**
- **The route:** `GET /api/c/:workspace/security-log`, with the permission `security-log:read` (Owners, who have 2FA). The company comes from the session, and rows are read through the company scope (TEN-1).
- **Filters:** a person (who acted, or whom it was about), an event, and a date range. Newest first, 50 at a time, with "Show older".
- **Each row:** when, what happened, the outcome, who, about whom, the IP, the device (browser and system, from the user agent), and the details allowed for that event, such as a role's old and new value.
  - A failed sign-in shows only the masked email typed, never its reason. The reason can say the password was right for an account in another company (TEN-1).
- **Read only:** no editing, deleting or export.
- **The page** is `/c/<workspace>/settings/security-log`, in the account menu beside Members for Owners. In English, Swedish, German and Arabic.

**3. The alerts (LOG-3)**
- **Plain-text emails,** in each recipient's language. Each one sent is also logged as `alert_sent`.

  | When | Who gets it | At most |
  |---|---|---|
  | An Owner invitation is sent, a role changes to or from Owner, or an Owner's account is switched off or on | every active Owner of the company, and the person concerned | each time |
  | 2FA locks after 10 wrong codes | that person | each time |
  | 5 failed sign-ins on one account | that person | already sent since T19 |
  | An Owner signs in on a device not seen before | that Owner. Not for their first device | each time |
  | An Owner signs in from a country not seen before | that Owner, in the same email as a new device | each time |
  | 20 or more refused sign-ins from one IP in 5 minutes (a wrong password or code, or the sign-in limit) | the operator (`OPS_ALERT_EMAIL`) | once an hour per IP |
  | 10 or more 5xx answers in 5 minutes | the operator | once an hour |

- **Devices:**
  - The cookie is `__Host-erp_device` (`erp_device` over plain HTTP locally). It holds 32 random bytes. It's `HttpOnly`, `SameSite=Strict`, `Secure` in production, and lasts 400 days.
  - It's set only for Owners, when a sign-in succeeds. The table `known_devices` keeps only its SHA-256 hash, and at most 10 devices per Owner.
  - The cookie signs nobody in: the password and 2FA code are still needed.
- **Countries:**
  - The country comes from DB-IP's data, looked up in memory: no network calls.
  - `owner_countries` keeps the countries each Owner has signed in from.
  - Private and unknown addresses have no country, so they never alert.
- **Clean-up:** devices and countries unused for 400 days are deleted, and a person's are deleted when they stop being an Owner.
- **The country data:**
  - `pnpm geo:update <file>` turns DB-IP's monthly CSV into `data/dbip-country-lite.bin.gz`: IPv4 ranges and IPv6 ranges by their first 64 bits, with neighbouring ranges of one country merged.
  - It's refreshed by a pull request every three months, with its date, size and hash in `data/README.md`.
  - "IP Geolocation by DB-IP", linked to db-ip.com, appears in the new-country email, on the legal pages and in `data/README.md` (CC BY 4.0).
- **`OPS_ALERT_EMAIL`** is required in production. Elsewhere it's optional, and without it the operator's alerts go to the app log only.

**Threat model:**

| STRIDE | Abuse case | Defence | Test |
|---|---|---|---|
| Tampering | The app's code, or injected SQL, edits or deletes events | Triggers; the app user can't drop triggers or truncate | Update, delete, truncate and drop trigger as the app user all fail; the cleanup deletes only events over 90 days old |
| Repudiation | An Owner denies changing a role or switching someone off | Each admin action is stored with who, whom, IP and request ID | Each action's event is in the table after it |
| Information disclosure | Secrets in the stored log | The detail allowlist, masked emails, IDs in columns | Secrets under unknown keys are stored nowhere; the log scan finds no test password, token or code |
| Information disclosure | An Owner reads another company's events, or learns about accounts elsewhere | The company from the session, the company scope, the TEN-1 sweep; a failed sign-in's reason isn't shown | The sweep covers `security_events`; B's events never appear in A's page |
| Information disclosure | A Manager or Employee reads the log | `security-log:read` is for Owners only | The route sweep: 403 for both |
| Denial of service | Refused requests flood the table | One stored event per IP, person and minute for the noisy events | 50 refused requests store one event |
| Denial of service | Alerts used to flood an inbox | Operator alerts once an hour; Owner alerts only follow actions that need an Owner and a fresh code | Repeated triggers send one email |
| Spoofing | A copied device cookie hides a new device | The cookie is `HttpOnly` and works only with the right person's password and code; another person's cookie counts as new | A wrong or someone else's device cookie alerts |
| Spoofing | A forged `X-Forwarded-For` fakes the IP or country | Only the configured proxy hop is trusted (T08) | A forged header changes neither |

**Rules touched:** LOG-1, LOG-2, LOG-3, LOG-4, TEN-1, ADM-1, ADM-3, SES-1, DB-1, DB-5, DB-6, INP-1, INP-3, GEN-2 (approved), DEP-3 (approved).

### As built in T24

- **As designed above,** in three parts, with the changes below.
- **Changed while building:**
  - **`security_events.id` is a random UUID,** not a growing number. TEN-1's sweep needs IDs nobody can guess. Newest first is by `created_at`, then `id`, and "Show older" passes both (`<ms>.<uuid>`).
  - **Each person has an email language** (`users.email_language`, migration 0008). Alerts are often caused by someone else, so the request's language is the sender's, not the recipient's. It's the language a person joined in, then the one they last signed in with (the right password is enough). English until then.
  - **Resending an Owner invitation alerts the Owners too:** a new link to become an Owner went out, and it needs a fresh code like the first.
  - **The 2FA-lock email comes only from sign-in.** Wrong codes when confirming an action don't count toward Better Auth's lock. That route has its own limit, 10 tries per session in 15 minutes, so it can't lock. A test shows both.
  - **The operator's alerts** count in 5-minute windows (the counter behind `validation_failed_repeatedly`). Once an hour has passed since the last alert, the next refused sign-in or error over the limit alerts, without waiting for a new window. Their `alert_sent` has no company, even when the request came from someone signed in, so no Owner sees them.
  - **A failed alert or device record is logged, and never fails the action or the sign-in** that caused it.
  - **Device cookies:** a cookie that isn't 43 base64url characters, or isn't this Owner's, counts as a new device, and the browser gets a cookie of its own.
- **The country data:** `dbip-country-lite-2026-12.csv.gz` (4.5 MB, 711,243 ranges) became a 2.2 MB file: 366,769 IPv4 and 344,531 IPv6 ranges, 251 countries. Checked against the CSV: the first and last address of every 50th range, 28,418 lookups, all equal. Its date, size, hash and credit are in `data/README.md`.
- **Files:**
  - the stored log: `security/security-log.ts`, `db/schema/security-log.ts`, migration 0007 with the triggers
  - the page: `security-log-routes.ts`, `shared/identity/security-log.ts`, `shared/user-agent.ts`, `SecurityLogPage.tsx`, `security-log-format.ts`, "Security log" in the account menu
  - the alerts: `alerts.ts`, `alert-emails.ts`, `sign-in-places.ts`, `security/ops-alerts.ts`, `security/geo.ts`, `scripts/geo-update.ts`, migration 0008 (`known_devices`, `owner_countries`, `users.email_language`), `OPS_ALERT_EMAIL`
- **The tests:**
  - `security-log.db.test.ts`: storing, the flood guard, redaction, the triggers as the app user, and the cleanup
  - `security-log-routes.db.test.ts` (14): order, names, details shown, other companies, filters and paging
  - `alerts.db.test.ts` (12): who hears about each Owner change, in which language, and the lock email
  - `sign-in-places.db.test.ts` (14): devices, countries, the cookie (never logged, stored or emailed: LOG-2), limits, other ways in, and the clean-up
  - `alert-emails.test.ts` (45): every alert email in four languages, the DB-IP credit, and nothing typed in a subject
  - `ops-alerts.test.ts` (10) and `geo.test.ts` (7)
  - the TEN-1 sweep covers the new route and table, and the ADM sweep the new permission
  - `e2e/security-log.spec.ts` (8): the page for an Owner, its filters, an alert's row, a Manager refused, and screenshots in English and Arabic, light and dark, at 375 and 1440 pixels
- **Checks:** 1,951 unit and database tests and 100 browser tests pass. Typecheck, lint, formatting, knip and `drizzle-kit check` are clean. Of twelve deliberate breakages of part 3, eleven were caught. The twelfth makes the 2FA-lock email ignore whether the lock has already ended; Better Auth clears an ended lock at the next wrong code, so the check is a guard that no test can reach today. Part 2's five were all caught.
- **Before the next deploy:** `OPS_ALERT_EMAIL` must be set on Hostinger, or the app refuses to start (SEC-2). The triggers are created there when the production database is (DB-1).

## 12. Configuration and dependencies

- **New environment variables** (SEC-2 schema): `SMTP_URL`, `MAIL_FROM` and `OPS_ALERT_EMAIL`, added when T21 needs them.
- **Keys:** from `COOKIE_SECRET` through `deriveKey`, with new purposes `auth` and `backup-codes`.
- **Database users** (DB-1): the migration user also gets `TRIGGER`, to create the security log's lock. The app user's rights don't change, and no job user is needed (T24, the owner's decision of 2026-12-11).
- **New dependencies:** each is free, and each is added only with the owner's approval and a licence check (DEP-3), in the task that needs it.

  | Package | Licence | For | Task |
  |---|---|---|---|
  | `better-auth` | MIT | passwords, sessions, TOTP | T19 |
  | `@node-rs/argon2` | MIT | Argon2id | T18 |
  | `nodemailer` | MIT-0 | email | T21 |
  | `uqr` or `qrcode` | MIT | the 2FA QR code | T20 |
  | a breached-password list | to be checked | AUTH-3 | T18 (Open question 3) |
  | DB-IP's country data | CC BY 4.0, with a credit line | LOG-3's new-country alert | T24 (Open question 5) |

## 13. Rate limits (RATE-1)

All use the database limiter from T08. The general limit of 100 per minute per IP still applies to everything else.

| Route | Limit |
|---|---|
| Sign-in and 2FA | 10 per 15 minutes per IP. After 5 failures on one account, each try waits longer, and the person is emailed |
| Password reset, "forgot workspace" | 3 per hour per email, 10 per hour per IP |
| Sign-up | 5 per hour per IP |
| Workspace check (`/available`, step 1) | 30 per minute per IP |
| Re-authentication | 10 per 15 minutes per session |
| Invitations and resends (T21) | 20 per hour per company |
| Invitation lookup and accept (T21) | 10 per 15 minutes per IP, each |
| Reset link lookup and change (T22) | 10 per 15 minutes per IP, each |

Every 429 carries `Retry-After` and is logged.

The RATE-1 exception for built static files is reviewed when T19 adds logins. The stricter limits above cover the API routes, so the plan is to keep it, with its review date of 2027-05-29.

## 14. Threat model (GEN-1)

**Where untrusted data enters:**
- the sign-up, sign-in, 2FA, reset, invite and workspace forms
- the links in emails
- the workspace in the URL
- cookies
- every request after sign-in

**Worth protecting:**
- each company's data
- accounts, which means passwords, TOTP secrets and backup codes
- the Owner role
- the security log

| STRIDE | Abuse case | Defence | Test |
|---|---|---|---|
| Spoofing | Password guessing or credential stuffing | Argon2id, the breached list, rate limits, account slowdown, TOTP for everyone | 11th try gets 429; breached and short passwords refused |
| Spoofing | A stolen session cookie | `HttpOnly`, `Secure`, `SameSite=Strict`, `__Host-`, short idle and total limits, bound to one workspace | Expired, logged-out and other-workspace sessions refused |
| Spoofing | Someone else's invite or reset link | 32-byte tokens, hashed, single use, short lifetimes, email must match | Used, expired and replaced tokens refused |
| Tampering | Changing `companyId` or an ID in a request | The company comes from the session; the scoped data layer | TEN-1 sweep |
| Tampering | Cross-site requests | CSRF token plus Origin check on every write (SES-3) | Missing, wrong and cross-origin all 403 |
| Repudiation | "I didn't change that role" | Append-only security log with request ID and IP | Update or delete of an event fails |
| Information disclosure | Finding out who has an account | One response for sign-up, sign-in, reset and "forgot workspace" | Known and unknown emails answer the same |
| Information disclosure | Secrets in logs | Masking and allowlists (LOG-2) | Log scan finds no test password, token or code |
| Denial of service | Flooding sign-up or email routes | Rate limits per IP and per email; honeypot; nothing stored before verification | Limits reached return 429 |
| Elevation of privilege | An Employee calling an Owner route, or promoting themselves | One admin guard, deny by default, no self role change, re-authentication, last-Owner rule | Route sweep; self-promotion refused |
| Elevation of privilege | Using the app before setting up 2FA | The guard lets only 2FA setup routes through | Every other route refused until 2FA is on |

**Rules touched:** TEN-1, AUTH-1…7, SES-1…3, ADM-1…3, RATE-1, LOG-1…4, INP-1, DB-1, DB-5, DB-6, GEN-2.

## 15. Project structure, code style and tests

```
src/server/modules/identity/
  auth.ts            Better Auth instance and its settings (§3)
  tenant.ts          tenant resolver and session guard
  scope.ts           forCompany(companyId): the scoped data layer
  routes/            signup, session, two-factor, invitations, members, password-reset, security-log
  service.ts         the flows, calling auth.api.* and the tables
  tokens.ts          32-byte tokens and their SHA-256 hashes
  mail/              email templates in EN, SV, DE and AR
src/server/db/schema/identity.ts
src/shared/identity/  permissions.ts, workspace-address.ts (Zod), shared with the client
src/client/modules/identity/  login, workspace step, 2FA setup, invite, reset, members, security log
tests/tenancy.db.test.ts      the TEN-1 sweep
```

**Code style** (as app.md §9):

```ts
app.post(
  '/api/c/:workspace/members/:id/role',
  { config: { access: 'members:manage' }, schema: { params: MemberParams, body: RoleChange } },
  async (request) => {
    const scope = request.company; // set by the tenant resolver and checked against the session
    requireRecentReauth(request); // ADM-2: within the last 5 minutes
    return members.changeRole(scope, request.params.id, request.body.role, request.user.id);
  },
);
```

**Tests** (test-driven, written with each slice):
- **Unit:** the permission matrix, the workspace-address rules and look-alikes, tokens, and the timeout logic.
- **API** (Fastify `inject` with the test MariaDB):
  - every route: success, 422, 401, 403, and 404 across companies
  - every Done when line of the rules above
- **Browser** (Playwright):
  - sign-up → email link → 2FA setup → dashboard
  - workspace step → login → 2FA → dashboard
  - invite → accept → 2FA
  - each in EN and AR, at 1440 px and 375 px
  - TOTP codes are computed in the test from the secret; emails come from the test transport
- **Coverage:** server-side identity code at least 90% of lines.

**Commands:** `pnpm test`, `pnpm test:coverage`, `pnpm test:e2e`, `pnpm db:generate` and `pnpm db:migrate`, as in app.md §7.

## 16. Boundaries

- **Always:**
  - every query through the scoped data layer
  - the company from the session
  - one response for known and unknown emails
  - tokens hashed at rest
  - every security event logged
- **Ask first:**
  - each new dependency in §12
  - a CAPTCHA or any other third-party service
  - any change to a login flow after approval (GEN-2)
- **Never:**
  - read the workspace from the request body
  - log a token, or store one without hashing it
  - let a session cross workspaces
  - mount Better Auth's own HTTP endpoints

**Not in V1:**
- passkeys
- "Sign in with Google or Microsoft"
- magic-link sign-in
- SMS codes
- changing a workspace address
- several workspaces open at once
- creating a second company from an existing account
- the operator console (T61)
- subdomains (T64)
- account and company deletion (`privacy`, T28)
- the full field-change history (phase 2)

## 17. Open questions

*Answered 2026-11-29: the owner approved all five recommendations. TEN-1 and the AUTH-4 exception are in security_Rules.md.*

1. **Better Auth with one exception, or our own code?**
   - Better Auth can't store backup codes hashed.
   - **Recommended:** keep Better Auth (app.md §6, and AUTH-1 asks for a maintained library). Store backup codes encrypted with a dedicated AES-256-GCM key, and record that as an AUTH-4 exception.
   - **The alternative** is our own sign-in, sessions and 2FA on `@node-rs/argon2`, `otplib` and Node's crypto. It meets every rule to the letter but needs an AUTH-1 exception instead.
2. **One account per person, or one per workspace?** *Changed 2026-12-11: the owner chose one company per account (§2, "T23a"). An address is still unique across ERP System.*
   - **Recommended:** one per person, with memberships, as in §2. One password and one 2FA device per person, and simpler invites for people in two companies.
   - **The alternative** is a separate account for each workspace, even with the same email, which keeps companies apart at the account level too.
3. **Breached-password list (AUTH-3).**
   - **Recommended:** a list kept in the repo and checked locally, with no network calls. For example, SecLists' top 100,000 (MIT), with the licence confirmed before adding.
   - **The alternative** is the Have I Been Pwned range API. It's free with better coverage, but it's a third-party service (GEN-2).
4. **Bot protection on sign-up.**
   - **Recommended:** honeypot, minimum fill time, rate limit and email verification, so no third party is involved.
   - **The alternative** is Cloudflare Turnstile, free but a third-party service.
5. **LOG-3's "new country" alert.**
   - **Recommended:** look the country up locally in DB-IP's free country database (CC BY 4.0, updated monthly, no network calls), with its credit line on the legal pages.
   - *2026-12-11: a compact copy is committed and refreshed every three months (§11, "T24: design").*
   - **The alternative** is new-device alerts only, with an exception for new-country alerts.

## 18. Acceptance criteria (app.md §5, identity)

- [ ] Anyone can create a company from the website. Sign-up creates the workspace (name, workspace address, country) and its Owner, after email verification (T18).
- [ ] One company never sees or changes another's data, through any route: the TEN-1 sweep passes (T18a, growing with every module).
- [ ] Sign-in goes workspace first, then the person's own email, password and TOTP code. There are no shared passwords (T19, T20).
- [ ] Sessions meet SES-1 and SES-2 and are refused in any other workspace (T19).
- [ ] TOTP is required for every role, with one-time backup codes (T20).
- [ ] The Owner invites employees by email with a role. Invites last 7 days and work once (T21).
- [ ] Password reset follows AUTH-6 (T22).
- [ ] The permission matrix is enforced on the server for every route, and the sweep passes (T23).
- [ ] The Owner can view the security log. Every LOG-1 event is recorded, protected (LOG-4) and redacted (LOG-2), and the alerts are sent (T24).
- [ ] Security pass 1 records every AUTH, SES, ADM, RATE, LOG and TEN result in the security_Rules.md Report (Checkpoint C).
