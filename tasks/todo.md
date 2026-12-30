# ERP System: task list

- **Plan:** [plan.md](plan.md)
- **Spec:** [app.md](../app.md)
- **Rules:** [security_Rules.md](../security_Rules.md)

**Before each task:** read CLAUDE.md, the parts of app.md and security_Rules.md the task touches, the latest chat.md entries, and the module spec.

**Every task is done only when:**
- its acceptance criteria and Done when checks are met
- its tests are written and passing
- `pnpm typecheck && pnpm lint && pnpm test && pnpm build` passes
- the app still works

Phases 0–2 are written out in full. Later tasks get filled in when their module spec is approved.

---

## Phase 0: Setup

### T01 · Install dev tools ✅ done 2026-11-28
**What:** install the free tools the project needs on this PC, without touching the existing Node 26.

**Acceptance:**
- [x] Node 24 LTS is available through fnm (`fnm use 24`), and Node 26 still works.
- [x] pnpm (12.23.0 is the current release, so it replaces 10), MariaDB 11.8 LTS (local service), gitleaks and Mailpit are installed.
- [x] Every tool is free and open source, and its source and version are noted in chat.md.

**Verify:** `node -v` (with 24 active), `pnpm -v`, `mariadb --version`, `gitleaks version` and `mailpit version` all print versions, and the MariaDB service is running.

**Rules:** DEP-3 (trusted sources only)
**Depends on:** the owner's OK
**Files:** none in the repo
**Size:** S

### T02 · Repository and quality tooling ✅ done 2026-11-28
**What:** turn `Business/` into a Git repo with the quality gates that stop bad commits from the very first one.

**Acceptance:**
- [x] **Git setup:**
  - `git init`
  - `.gitignore` covers `.env*` (except `.env.example`), `node_modules`, `dist`, logs, uploads and backups
  - `.env.example` holds placeholders only
- [x] **Project config:**
  - `package.json` pins `packageManager: pnpm@12.23.0` and `engines.node: 24.x`, with a `.node-version` file set to `24`
  - dependency install scripts are blocked by default: in pnpm 12 that's `allowBuilds` plus `strictDepBuilds: true` in `pnpm-workspace.yaml`, which replace `onlyBuiltDependencies`
- [x] **Code checks:** TypeScript strict, ESLint with typescript-eslint, Prettier and Vitest are set up, with an `.editorconfig`.
- [x] **Secret check:** a gitleaks pre-commit hook blocks a commit that contains a fake secret.

**Verify:**
- `pnpm typecheck && pnpm lint && pnpm test` passes
- committing a file with `AKIA…`-style test text is blocked
- `gitleaks git` reports nothing

**Rules:** SEC-1, GIT-1, DEP-3
**Depends on:** T01
**Files:** `.gitignore`, `.env.example`, `package.json`, `tsconfig.json`, `eslint.config.js`, plus a hook script. This is project setup, so it touches more than 5 files once.
**Size:** M

---

## Phase 1: platform

### T03 · Spec: platform
**What:** write `spec/SPEC-platform.md`.

It covers:
- the folder layout
- how Fastify serves the client
- the security middleware order
- how the logger redacts sensitive data
- the i18n approach and RTL rules
- the theme
- the CI steps
- the deploy steps
- the threat model (GEN-1)

**Acceptance:**
- [x] The spec covers each module criterion in app.md §5 for `platform` and lists the rules it implements. Written 2026-11-28: [spec/SPEC-platform.md](../spec/SPEC-platform.md).
- [x] The owner approves it. Approved 2026-11-28.

**Verify:** owner approval is recorded in chat.md. ✅ done
**Depends on:** T02
**Files:** `spec/SPEC-platform.md`
**Size:** S

### T04 · Hello-world vertical slice ✅ done 2026-11-28
**What:** the smallest real app: a React page served by Fastify, which calls `/api/health` and shows the result.

**Acceptance:**
- [x] `pnpm dev` runs Vite and the server with live reload. `pnpm build` writes `dist/client` and `dist/server`.
- [x] `pnpm start` serves the built page and `/api/health` → `{ "status": "ok" }` from one process.
- [x] Unknown `/api/*` routes return a JSON 404. Unknown page routes return the app, so client routing works.

**Verify:**
- an API test using `app.inject` checks `/api/health` and the 404
- a Playwright smoke test loads the page and sees "ok"

**Rules:** SEC-3 (no stack traces in the 404 body)
**Depends on:** T03
**Files:**
- `src/server/index.ts`
- `src/server/app.ts`
- `src/client/main.tsx`
- `src/client/App.tsx`
- `vite.config.ts`
- the test files

**Size:** M

### T05 · Hosting spike on Hostinger ✅ done 2026-11-28
**What:** deploy the hello-world app to the Hostinger target by archive upload, to answer the open hosting questions before any feature exists.

This overwrites Hostinger's placeholder site, so **the owner approves the deploy first.** Approved 2026-11-28.

**Acceptance:**
- [x] The Node.js app runs on the target domain over HTTPS, and `/api/health` answers.
- [x] **Persistence:** a file written to a candidate storage folder outside the deploy path survives a second deploy. The chosen path is recorded in `spec/SPEC-platform.md`. It's `$HOME/erp-storage`, which survived 4 deploys.
- [x] **Exposure:** the source files, `package.json` and `.env` aren't reachable over HTTP (SEC-4 probe). The memory limit and Node version found are recorded. `probe-live.sh` passed 35/35, Node is 24.22.3, and the memory limit isn't visible (83 MB RSS at boot).

**Verify:** a probe script (curl) checks status codes, plus one redeploy, then the results go in chat.md.

**Rules:** SEC-4, HDR-1
**Depends on:** T04, and the owner's OK to deploy
**Files:**
- `scripts/probe-live.sh`
- `spec/SPEC-platform.md` (findings)

**Size:** S

### T06 · Security baseline middleware ✅ done 2026-11-28
**What:** the protections every response needs, before any feature is built.

**Acceptance:**
- [x] Helmet sends every HDR-2 header with the CSP from security_Rules.md, HSTS is on (HDR-1), and `X-Powered-By` is gone. *Pulled forward into T05 so the spike deploy met the Critical header rules. Tested in `src/server/security/headers.test.ts` and live with `probe-live.sh`.*
- [x] **Client IP:** `trustProxy` is set from `TRUST_PROXY_HOPS` (1 on Hostinger, per the T05 facts). A test shows a forged `X-Forwarded-For` can't change `request.ip`. *`http/pipeline.test.ts` replays the exact header Hostinger delivered for a forged request.*
- [x] **CORS:** there's no CORS at all by default (HDR-3). *A simple request and a preflight from another origin both get no `access-control-*` headers.*
- [x] **Body limit:** request bodies over 1 MB get a 413.
- [x] **Errors:** responses are generic JSON with a request ID (SEC-3). Details go to the log only. *Validation errors are 422 with field codes, and neither submitted values nor unknown field names are echoed.*
- [x] **Startup:** the app refuses to start when an environment variable is missing or invalid, without printing values (SEC-2). *`config/env.test.ts`, plus `index.test.ts`, which starts the real entry file.*
- [x] **Logging:** structured JSON logs redact passwords, tokens, cookies and authorization headers (LOG-2). *Also: one line per request with the path but no query string, and `maskEmail()`.*
- [x] **Also built** (SPEC-platform §5.2, §5 step 10, §5.7):
  - every route must declare `config.access` or the app won't start, and non-public routes answer 401 until identity exists
  - Zod validation with 422 field codes
  - 30 s request timeout
  - static files served through our own route, so it carries an access declaration too

**Verify:** API tests for:
- the header values
- no CORS header for a foreign `Origin`
- 413 on a 2 MB body
- a thrown error giving a generic body
- startup failing on a missing variable
- the log containing no test secret

**Rules:** HDR-1, HDR-2, HDR-3, INP-1, SEC-2, SEC-3, LOG-2
**Depends on:** T04
**Files:**
- `src/server/security/headers.ts`
- `src/server/security/errors.ts`
- `src/server/config/env.ts`
- `src/server/logger.ts`
- the test files

**Size:** M

### T07 · Database layer ✅ done 2026-11-28
**What:** a MariaDB connection, Drizzle schema setup, migrations, and a separate test database for API tests.

**Acceptance:**
- [x] **Commands:** `pnpm db:generate`, `pnpm db:migrate` and `pnpm db:seed` work, and migrations are files under `migrations/`. *Also `pnpm setup:local`, which creates the local databases and users.*
- [x] **Users:** the app connects as a user with only SELECT, INSERT, UPDATE and DELETE rights. Migrations run as a separate user (DB-1). *Done locally and tested. On Hostinger a database has only one user, so this is an open decision for the first production database (COMPLIANCE.md §3).*
- [x] **Tests:** API tests run against a fresh test database, reset between test files. Every business table includes `company_id`, and the few system tables without it (rate-limit counters, migration history) are listed in `COMPLIANCE.md`.

**Verify:**
- a test proves the app's database user can't run `DROP TABLE`
- migrating up on an empty database works
- the test run leaves no data behind

**Rules:** DB-1, DB-2, INP-3
**Depends on:** T06
**Files:**
- `src/server/db/client.ts`
- `src/server/db/schema.ts`
- `drizzle.config.ts`
- `scripts/db-users.sql`
- the test setup

**Size:** M

**Note for T08:** the `rate_limit_counters` table already exists, as T07's first migration. COMPLIANCE.md promises that client IPs in `bucket` are stored only as a keyed hash.

### T08 · Rate limiting and CSRF ✅ done 2026-11-29
**What:** abuse protection that every later route gets automatically.

**Acceptance:**
- [x] **Limits:** the general limit is 100 requests per minute per IP, with counters in the database. Going over returns 429 with `Retry-After` and logs the event. A helper lets routes set stricter limits (RATE-1).
  - The count survives a restart (tested against MariaDB).
  - If the store can't be reached, requests fail closed with 503.
  - Buckets hold a keyed hash of the IP, never the IP itself, with IPv6 counted per /64.
- [x] **CSRF:** `POST`, `PUT`, `PATCH` and `DELETE` need a valid CSRF token and a matching `Origin`. Otherwise the request gets 403 and the event is logged (SES-3).
  - The token is taken from the `x-csrf-token` header only, never the body.
  - The cookie is signed, HttpOnly and SameSite=Strict, and `__Host-` + Secure in production.
- [x] **Changes only by write requests:** a `GET` never changes data. A lint check or code review enforces this. *By code review: GET, HEAD and OPTIONS skip the CSRF check, so a GET that writes would be a review finding.*

**Verify:** API tests for:
- the 101st request getting 429
- the counter surviving an app restart
- a missing CSRF token, a wrong token and a foreign `Origin` each getting 403

**Rules:** RATE-1, SES-3, LOG-1
**Depends on:** T07
**Files:**
- `src/server/security/rate-limit.ts`
- `src/server/security/csrf.ts`
- a schema addition
- the test files

**Size:** M

### T09 · Design direction
**What:** set the visual direction with Impeccable before building screens. The owner chose five switchable designs, each modelled on a reference dashboard (chat.md, 29 November 2026): Soft, Classic, Violet, Workspace and Sky, each in light and dark. Emil Kowalski's skills guide motion.

**Acceptance:**
- [x] The owner approves the five designs from the preview (`.impeccable/mocks/designs/index.html`).
- [x] `src/client/styles/tokens.css` holds the tokens for all five designs in light and dark: colours, fonts, sizes, corners and shadows.
- [x] Colour contrast meets WCAG 2.2 AA in all ten design and theme combinations.
- `DESIGN.md` moved to T10: Impeccable's documenter writes it from the built shell.

**Verify:**
- a contrast test over every token pair
- the owner's approval recorded in chat.md

**Depends on:** T04
**Files:**
- `src/client/styles/tokens.css`, `app.css`, `designs.ts` and `tokens.test.ts`
- `vite.config.ts` (Tailwind plugin, no inlined assets)
- `src/client/main.tsx`

**Size:** S

### T10 · App shell
**What:** the frame every module plugs into.

**Acceptance:**
- [x] **Layout and navigation:** a sidebar on desktop and a drawer on phones, usable from 360 px wide. React Router handles one route group per module.
- [x] **Design:** one of the five designs, switchable from the header. **Theme:** light, dark or system. **Language:** EN, SV, DE or AR, where AR sets `dir="rtl"` and the layout mirrors through logical CSS properties. All three are saved per browser for now, and per user once identity exists.
- [x] **Translations:** no text is written directly into components. A test fails if any locale is missing a key.
- [x] **Design system record:** `DESIGN.md` (and Impeccable's `.impeccable/design.json`) describes the tokens, type scale, RTL rules and how designs switch. Impeccable's documenter writes it from the built shell, after the finish review against the direction contract.

**Verify:**
- Playwright in EN and AR at 375 px and 1440 px, with screenshots of every design in both themes
- the i18n key-parity test

**Depends on:** T09
**Files:**
- `src/client/App.tsx`
- `src/client/components/layout/*`
- `src/client/i18n/*`
- `e2e/shell.spec.ts`

**Size:** M

### T11 · CI and Git deploy
**What:** GitHub Actions checks every push. Hostinger deploys from the `production` branch, as approved in SPEC-platform §10: `main` is for everyday work and never deploys.

**Acceptance:**
- [x] **CI:** installs from the frozen lockfile with scripts blocked, then runs typecheck, lint, tests (with a MariaDB service), `pnpm audit --prod`, `gitleaks git`, knip and build.
- [x] **Blocking:** any failing step blocks merging to `main` and `production`. GitHub secret scanning and push protection are turned on.
- [ ] **Deploy:** Hostinger is connected to the repo's `production` branch. Nothing moves `production` without the owner's approval of that deploy.
  - **Waits for the first real deploy:** connecting Hostinger to a branch deploys it straight away, and production can't start until its database (DB-1) and `COOKIE_SECRET` exist.

**Verify:**
- [x] a pull request with a failing test is blocked (#4: CI failed, merge state BLOCKED, closed unmerged)
- [x] a clean pull request passes (#3: CI passed, merged)

**Rules:** DEP-1, DEP-2, DEP-3, GIT-1, REV-2
**Depends on:** T08, plus the owner creating the GitHub repo (see plan.md Open Questions)

**Before the next deploy:** the app refuses to start in production without these settings:
- `COOKIE_SECRET` (since T08): **a secret**, so the owner types it into hPanel. Use 32+ random characters, different from development.
- the database login (since T07), once the production database exists
- the settings below (since T06), which aren't secrets, so Claude can set them through the connector with the owner's OK:
- `APP_ORIGIN=https://upright-darksalmon-hummingbird-32.hostingersite.com`
- `TRUST_PROXY_HOPS=1`
- `STORAGE_DIR=<domain folder>/erp-storage`

Then check with `probe-live.sh`.
**Files:**
- `.github/workflows/ci.yml`
- `knip.json`

**Size:** S

### Checkpoint A: platform
- [ ] All checks pass, and the hello-world app is live on Hostinger with the security headers
- [ ] The hosting spike findings are recorded
- [ ] The owner reviews before Phase 3

---

## Phase 2: jurisdiction

Phase 2 can run alongside Phase 1, and it only touches `src/shared/jurisdiction/`.

### T12 · Spec: jurisdiction
**What:** write `spec/SPEC-jurisdiction.md`. It covers:
- the shared interface every country pack implements
- each value with its official source (Skatteverket, Bolagsverket, German federal law)
- how new countries get added

**Acceptance:**
- [x] Every value in app.md §2's country table has a cited source.
- [x] The owner approves the spec (2026-11-29).

**Depends on:** T02
**Files:** `spec/SPEC-jurisdiction.md`
**Size:** S

### T13 · Country interface, money and VAT
**What:** the `Jurisdiction` interface, plus SE and DE packs for currency, VAT rates and totals.

**Acceptance:**
- [x] `getJurisdiction('SE' | 'DE')` returns a typed pack, and an unknown country is a type error.
- [x] Invoice totals are calculated per VAT rate on the net sum, rounded half away from zero (half-up for positive amounts), in integer minor units. The small-business exemption gives zero VAT.
- [x] 100% branch coverage, enforced in CI by `pnpm test:coverage`.

**Verify:** `pnpm vitest run src/shared/jurisdiction --coverage`, using worked examples from official guidance as test cases.

**Rules:** INP-4
**Depends on:** T12
**Files:**
- `src/shared/jurisdiction/index.ts`
- `types.ts`
- `se.ts`
- `de.ts`
- `money.ts`
- `dated.ts` (dated values) and `vat.ts` (rate lookups)
- the tests, including the freshness tests (`freshness.test.ts`)

**Size:** M

### T14 · ID and bank validators
**What:** validation for the company and customer IDs used in both countries.

**Acceptance:**
- [x] **Swedish IDs:** organisationsnummer (Luhn) and the Swedish VAT number (`SE` + 10 digits + `01`).
- [x] **German and bank IDs:** USt-IdNr. format, IBAN (mod-97) and Bankgiro (check digit). The spec's Steuernummer format and BIC checks are in too.
- [x] 100% branch coverage, with valid and invalid examples for each.

**Verify:** `pnpm vitest run src/shared/jurisdiction --coverage`
**Depends on:** T13
**Files:**
- `src/shared/jurisdiction/validators.ts`
- `types.ts` (`Validators`), and each pack's `validators`
- the tests

**Size:** S

### T15 · Public holidays
**What:** public holidays for any year: Swedish national days (plus the de-facto days off, which can be switched off) and German days per federal state.

**Acceptance:**
- [x] Easter-based dates are calculated, not hardcoded, and tested against published calendars for at least 2025–2030. (Easter against the PTB's table for 1980–2031.)
- [x] All 16 German states are correct, including the state-only days (e.g. Fronleichnam, Reformationstag). Each was checked against its state law on 2026-11-29.
- [x] 100% branch coverage.

**Verify:** `pnpm vitest run src/shared/jurisdiction --coverage`
**Depends on:** T13
**Files:**
- `src/shared/jurisdiction/holidays.ts`
- `types.ts` (`Holiday`, `HolidayOptions`, `GermanState`), and each pack's `holidays`
- the tests

**Size:** M

### T16 · Invoice rules and other country values
**What:** the remaining country values the later modules need.

**Acceptance:**
- [x] **Invoices:** required invoice fields per country, each with its source. Exemption-note wording copied from official sources.
- [x] **Other values:** minimum leave days, retention years per record type, and which legal pages are required.
- [x] 100% branch coverage.

**Verify:** `pnpm vitest run src/shared/jurisdiction --coverage`
**Depends on:** T13
**Files:**
- `src/shared/jurisdiction/invoice-rules.ts`
- `leave.ts`
- `se.ts` and `de.ts` (retention and legal pages)
- `types.ts`
- the tests

**Size:** S

### Checkpoint B: jurisdiction
- [x] 100% branch coverage on `src/shared/jurisdiction/`
- [x] Every value is linked to a source in the spec
- [x] The owner reviews (approved 2026-11-29)

---

## Phase 3: identity and companies
*These tasks get filled in when `spec/SPEC-identity.md` is approved. The headline criteria come from app.md §5. Many companies share one installation (owner's decision, 29 November 2026), so tenancy is designed in here, before any login exists.*

- [x] **T17 · Spec: identity and tenancy.** Approved 2026-11-29: `spec/SPEC-identity.md`.
  - Check Better Auth against AUTH-1…7, SES-1…2 and ADM-1…3 using its official docs. Record any gaps.
  - **Tenancy model:** each company is a workspace with a unique, readable address (`nordvik-lund`).
    - Every company-owned table is scoped by `company_id` on the server, never by what the browser sends.
    - The workspace is found from the path (`/c/<workspace>/…`) or, later, the subdomain (T64), by one tenant resolver.
  - **Sign-in flow:** workspace first, then the employee's own login (plan.md Open question 3).
  - **Routes:** the public website takes `/`, sign-in and sign-up move to `/login` and `/signup`, and the app moves under `/c/<workspace>/`.
  - A new Critical security rule, **TEN-1 (tenant isolation)**, with its Done when test, added to `security_Rules.md`.
  - Threat model.
  - Owner approval.
- [x] **T18 · Company sign-up** (replaces the one-time setup wizard). Built 2026-11-29; it ends at "Your company is ready", and signing in follows in T19.
  - Anyone can create a company from the website.
  - Sign-up creates the company (name, workspace address, country SE/DE) and its Owner account, then sends them to set up 2FA.
  - Argon2id hashing (AUTH-2) and the password policy (AUTH-3).
  - Workspace addresses are checked for format, reserved words (`www`, `api`, `admin`, …) and look-alikes.
  - Sign-up is rate limited (RATE-1: 5 per hour per IP) and protected against bots without a paid service.
- [x] **T18a · Tenant isolation.** Built 2026-12-09 (SPEC-identity §4, "As built in T18a"). The route-level checks start with the first company routes, after T19.
  - Company-owned data is only reached through a scoped data layer that adds `company_id` to every query.
  - **Tests:** a user of company A can't read, change, list, count or guess an ID from company B, through any route. This test sweep grows with every module.
  - Seed data has two demo companies, one Swedish and one German.
- [x] **T19 · Sign-in, logout and sessions.** Built 2026-12-10 (SPEC-identity §7, "As built in T19"). The 2FA step follows in T20.
  - **Step 1:** enter the workspace address. "Forgot it?" emails every workspace for that address, and answers the same whether the email is known or not (AUTH-5).
  - **Step 2:** the employee's own email, password and 2FA, on `/c/<workspace>/login`. There's no shared company password: every person has their own login.
  - Sessions belong to one workspace. A session from company A is refused in company B.
  - Cookie flags (SES-1) and timeouts (SES-2).
  - Generic errors (AUTH-5).
  - Login rate limits (RATE-1).
  - Sign-in UI in all four languages.
- [x] **T20 · TOTP 2FA.** Built 2026-12-10 (SPEC-identity §8, "As built in T20").
  - Setup is required at first login, for every role.
  - Backup codes, encrypted under the approved AUTH-4 exception (Better Auth decrypts them to compare).
  - Admin pages need MFA (AUTH-4): every route that needs a session refuses one without 2FA.
- [x] **T21 · Email and invitations: employee accounts.** Built 2026-12-11 (SPEC-identity §9, "As built in T21").
  - The company Owner creates employee accounts by invitation and gives each one a role (Owner, Manager or Employee), with the permissions in app.md §5.
  - The Owner can change a role or switch an account off at any time. Switching an account off signs it out everywhere.
  - Nodemailer, with Mailpit in development.
  - Invites expire after 7 days and work once.
  - Accepting an invite sets a password and 2FA.
- [x] **T22 · Password reset.** Built 2026-12-11 (SPEC-identity §9, "As built in T22").
  - 30-minute single-use tokens.
  - Other sessions are signed out.
  - A notification email is sent (AUTH-6).
- [x] **T23 · Permissions guard.** Built 2026-12-11 (SPEC-identity §10, "As built in T23").
  - The permission matrix as code, with `requireAuth` and `requirePermission`.
  - A test sweeps every route for 401/403 (ADM-1…3).
  - Re-authentication for destructive actions.
  - Another Owner resets someone's lost 2FA (moved here from T21).
- [x] **T23a · One company per account.** Approved and built 2026-12-11 (SPEC-identity §2, "T23a" and "As built in T23a"; a login change, GEN-2).
  - A unique key on `memberships.user_id`.
  - An invitation to an address that already has an account explains it and can't be accepted.
  - Joining with an existing account is removed.
  - The seed, the password reset page and T23's reset follow the new model.
- [x] **T24 · Security log.** Built 2026-12-11 (SPEC-identity §11, "T24: design" and "As built in T24").
  - Every LOG-1 event, with redaction (LOG-2).
  - A view for the Owner.
  - Alerts by email (LOG-3).
  - Protection against edits (LOG-4).

### Checkpoint C and security pass 1
- [x] Every AUTH, SES, ADM, RATE, LOG and TEN rule passes its Done when test, and the result goes in the security_Rules.md Report. Done 2026-12-11 as security pass 1, over every rule: five missing proofs written (AUTH-1, AUTH-5, INP-1, INP-2, DB-6), no vulnerability found.
- [ ] **Security pass 2** runs here if this is the first deploy of real features: HTTPS, headers, exposed files, debug mode. Not yet: the owner decides when to deploy. Before it, `OPS_ALERT_EMAIL` in hPanel and DB-1's production exception.
- [x] The owner reviews (approved 2026-12-11)

## Phase 3b: the public website
*The landing page visitors see first. Its header and hero lead to company sign-in and sign-up, so it follows Phase 3. It's a "persuade" surface with its own design direction, separate from the app's five designs.*

- [x] **T24a · Spec and design: the website.** Approved 2026-12-14: `spec/SPEC-website.md`, with the recommendations for its six open questions.
  - **Tools:** the scroll-craft skill, Impeccable and Emil Kowalski's skills. Figma was dropped ("Skip Figma this time"): the design was reviewed in a browser prototype (`scrollcraft/builds/website/`, which git ignores).
  - **The direction:** one continuous 3D world. A glass tower at blue hour, the ride up its facade, the top-floor office with one screen per module, the country switch at the window wall that regrades the city and every screen, and the close in the corner office.
  - **Sections:**
    - a header with **Log in** and **Create your company**
    - a hero with **Create your company** and **Try the demo**
    - the services, one section per module: tasks and projects, customers, quotes and invoices, expenses, calendar, staff and leave, dashboard and reports
    - Sweden and Germany rules, the four languages with right-to-left, and the security work
    - a footer with the legal pages and the source code
  - **Bounds:** WCAG 2.2 AA. A calm version under `prefers-reduced-motion`. The main content within 2.5 s on simulated 4G. No layout shift. The app's CSP unchanged.
  - **Truth:** only real facts, computed from the code. No invented customers, testimonials, logos or numbers (PRODUCT.md).
  - **The demo company** became T24d (Phase 9), a login change approved with the spec (GEN-2).
- [ ] **T24b · Build the website** (SPEC-website §10).
  - A second page in the same Vite build (`src/client/website.html`), with no React, so the CSP stays strict and the first load small. The server sends it for `GET /` only.
  - **New dependencies (approved 2026-12-14):** `three` (MIT) and `@axe-core/playwright` (MPL-2.0), each with a DEP-3 note.
  - Every fact from `jurisdiction` and security_Rules.md at build time. Unbuilt modules are marked **Being built**, checked against app.md §5 by a test.
  - The calm version for reduced motion, no WebGL2 and data saving. three.js loads only after the first paint.
  - All four languages, with Arabic mirrored, the screens included. A menu for the language, the country and Log in on phones and narrow tablets. It works from 360 px to wide screens.
  - The footer links to the legal pages (T29) and the source code. **The website goes live only with T29's pages.**
  - **Tests:**
    - unit: the timeline, the facts, the truth check, the rule count, the address values, the key parity
    - Playwright: every action leads to the right page, no CSP violations, no horizontal scroll, the reduced-motion version works, keyboard and focus, the country switch, no API calls, nothing drawn while idle, axe-core and contrast
    - the performance budgets in CI (SPEC-website §7)
  - Impeccable's finish review, a check on a real phone, and screenshots for the CV.
  - **Built (2026-12-19, branch `feat/t24b-website`):** the page, the world, the calm version, four languages, the tests and the CI budgets, all passing. Also needed to meet §7: compressed copies of the built files, the text held back until its fonts load, and the WebGL2 check moved after the first paint (chat.md). **Finish review done (2026-12-19):** eight fixes and the owner's two choices (chat.md). **Left:** a real phone, screenshots for the CV.
- [x] **T24c · Website and sign-in, end to end.**
  - Playwright walks the full journey: website → Create your company → set up 2FA → the new company's dashboard. Then sign out → Log in → workspace → employee login.
  - **Done (2026-12-19, branch `feat/t24c-journey`):** `e2e/journey.spec.ts`, four steps in order, each in a fresh browser. The Owner signs up from the website and invites an Employee, the Employee joins, then both sign in again from the website's Log in: the Owner on a desktop, the Employee on a phone (chat.md).

### Checkpoint C2
- [x] The website passes its performance, accessibility and CSP tests (SPEC-website §6–§8). CI passed on `main` at `1e6c8b2`: the browser tests (axe-core, contrast, keyboard, reduced motion, CSP) and the performance budgets.
- [x] The owner reviews (approved 2026-12-20)

## Phase 4: privacy, notifications, company
- [x] **T25 · Specs:** `SPEC-notifications`, `SPEC-company` and `SPEC-privacy`, approved by the owner on 2026-12-20 ("Approve them"), with the recommendations for all 7 open questions. This is the GEN-2 approval for the items in SPEC-company §9.4 and SPEC-privacy §15, and the DB-5 exception is in security_Rules.md (chat.md).
- [x] **T26 · Notifications** (SPEC-notifications). Built 2026-12-21.
  - A service other modules call: `notify()` inside their transaction, with registered types, grouped repeats, and at most 500 per person.
  - Labels resolved when shown, with an access check: nobody sees an item they can't open.
  - A bell with the unread count, polling every 60 s while the tab is visible, on a route that doesn't keep the session alive (SES-2).
  - Mark as read, one or all.
  - The first event, from `identity`: "<name> joined as <role>", to the person who invited them.
- [x] **T27 · Company profile** (SPEC-company). Built 2026-12-21.
  - Fields per country, validated by `jurisdiction`, including a GmbH's or UG's register details. `jurisdiction` gains postal codes, a Plusgiro check and the number format defaults.
  - ID numbers and bank details encrypted with `DATA_KEY` (DB-3). Bank details change only with a fresh 2FA code, and every Owner is emailed.
  - Logo upload (INP-5): PNG or JPEG up to 1 MB, metadata removed, stored under `STORAGE_DIR/uploads`.
  - The country locks once the first quote or invoice exists, drafts included.
  - **Before the deploy that brings it:** you set `DATA_KEY` in hPanel.
- [x] **T28 · Export and deletion framework** (SPEC-privacy §4–§7). Built 2026-12-21. Customers' export and deletion come with T32.
  - Each module registers its own export and delete handlers, and a test fails the build for any table that isn't declared.
  - ZIP export for one person or the whole company, built while it downloads, with spreadsheet formulas defused.
  - Deletion with anonymisation and re-authentication (DB-5), showing what's kept by law first.
  - Deleting the whole company, after the export step: every member is told, and its address is reserved for 90 days. T24d reuses it.
- [x] **T29 · Legal pages** (SPEC-privacy §8). Built 2026-12-21.
  - ERP System's own privacy notice, imprint and terms, in four languages: the pages the website's footer links to. Your name and a mailbox on the domain, with no postal address. **The website goes live only once they exist** (SPEC-website §13, question 3).
  - the credit "IP Geolocation by DB-IP", linked to db-ip.com: its CC BY 4.0 licence asks for it wherever a country is used (T24, `data/README.md`)
  - each company's staff privacy notice: SE in Swedish and English, DE in German and English, filled from the company's profile, with the right data protection authority (`jurisdiction` gains the 16 German states' authorities and IMY). From the account menu, and from an invitation link before joining.
  - `jurisdiction`'s German Impressum entry goes: companies have no public page in V1
  - **Before the deploy that brings it:** you create the mailbox in hPanel and set `CONTACT_EMAIL` to it. The site won't start without it.
- [x] **T30 · Backups and retention** (SPEC-privacy §9–§11). Built 2026-12-21. The three steps below wait for the first deploy.
  - Tested on the real plan: Hostinger's cron can start the daily job over HTTPS (option A), with `JOBS_TOKEN` read from a file.
  - A nightly database dump, encrypted with `BACKUP_KEY`, and an uploads snapshot of hard links, kept for 30 days. `pnpm db:restore` loads one into an empty database.
  - The retention job, taking over the in-process timers. A failed step or a missed night emails `OPS_ALERT_EMAIL`.
  - **Before the deploy that brings it:** you set `BACKUP_KEY` and `JOBS_TOKEN` in hPanel, and keep `BACKUP_KEY` in your password manager. The site won't start without them.
- [ ] **After the first deploy: start the nightly job.** You make the header file and the cron job (SPEC-privacy §11, "Setting it up").
- [ ] **After the first nightly backup: the first restore test (DB-4).** Restore it into a local database, and record the date and result in security_Rules.md's Report. Then add a line here with the next quarter's date.

### Checkpoint D
- [x] Type check, lint, tests and build pass. CI passed on `main` at `1dc5d39`, which has all of phase 4.
- [x] Phase 4's acceptance criteria (app.md §5) are met, except the ones that wait for something else:
  - exporting and deleting a customer: T32 (built 2026-12-22), and records the law says to keep: T43
  - the other notification events: each comes with its module
  - company details on every quote and invoice: T43 and T44 (built 2026-12-24)
  - the backup criterion: a real nightly backup restored, after the first deploy
- [x] The security rules phase 4 touches meet their Done when lines, except DB-4's restore test (after the first deploy). One missing proof is now written: script text in the company details (INP-2).
- [x] The owner reviews (approved 2026-12-21)
- **Security pass 2** still runs before the first deploy. The owner decides when that is.

## Phase 5: customers, staff
- [x] **T31 · Specs:** `SPEC-customers` and `SPEC-staff`, approved by the owner on 2026-12-22 ("Approve both"), with the recommendations for all 9 open questions. This is the GEN-2 approval for the items in SPEC-customers §9 and SPEC-staff §12 (chat.md).
- [x] **T32 · Customers** (SPEC-customers §3 to §5, §7). Built 2026-12-22.
  - List with search, tags, sorting and archive, within 300 ms (p95) with 10,000 customers.
  - Person or company, with contact details and VAT ID.
  - `jurisdiction` checks every EU country's VAT ID format. The VAT ID is encrypted and tied to its row (DB-3), and Employees don't see it.
  - Matches the permission matrix.
  - `privacy` exports and deletes one customer.
- [x] **T33 · Customer notes** (SPEC-customers §6). Built 2026-12-22.
  - Each records its author and time. Authors change and delete their own; Owners and Managers can delete anyone's.
  - An archived customer's notes can only be read.
  - In a customer's, a member's and the company's export, and in the staff privacy notice.
- [x] **T34 · Employee profiles** (SPEC-staff §3). Built 2026-12-22.
  - Linked to user accounts, with a manager. Only Owners edit them (`staff:manage`), and each person their own phone number.
  - Leave days default to the country minimum.
  - Minimal fields only (DB-5), and a section in the staff notice.
- [x] **T35 · Leave requests** (SPEC-staff §4 to §6, §8, §10). Built 2026-12-22.
  - Create, cancel, approve and reject. Sick leave is reported, not approved.
  - Notifications to both sides, which never say what type of leave it is.
  - The type of leave is encrypted (DB-3), sick leave has no reason, and colleagues see "Absent" for every type.
  - Leave is deleted two years after its leave year. The impact assessment is in COMPLIANCE.md, section 6.
- [x] **T36 · Leave balance** (SPEC-staff §7). Built 2026-12-22.
  - The form and the request also have what T35 left out: the days left, the warning when there aren't enough, and the balance after approval (§4).
  - Counts working days only, excluding weekends and holidays from `jurisdiction`.
  - Half days allowed. The country's leave year, the first year and one adjustment per person and year.
  - The company page switches on Germany's town-only holidays (SPEC-jurisdiction, Open question 3).
  - The BAG's ruling 9 AZR 179/15 was read in full before Germany's first-year rule was built.

### Checkpoint E
- [x] Type check, lint, tests and build pass on `test/checkpoint-e`. CI on `main` is red at `c49e3de` (T36's merge) because of one test that failed at random; this branch fixes it.
- [x] Phase 5's acceptance criteria (app.md §5) are met, except the ones that wait for something else:
  - approved leave in the calendar as "Absent": T47 to T49 (its data is built and tested). Done with T49, 2026-12-25.
  - what an invoice needs from a customer, and its own copy of the buyer's details: T43
  - a customer's history tab: T55
- [x] The security rules phase 5 touches meet their Done when lines. One missing proof is now written: days added to someone's leave while they're being deleted.
- [x] The owner reviews (approved 2026-12-23)
- **Security pass 2** still runs before the first deploy. The owner decides when that is.

## Phase 6: tasks, sales
- [x] **T37 · Specs:** `SPEC-tasks` and `SPEC-sales`, approved by the owner on 2026-12-23 ("Approve both"), with the recommendations for all 9 open questions. This covers the GEN-2 items and packages in SPEC-tasks §12 and SPEC-sales §15 (chat.md). The PDF library is PDFKit. Its documentation says it makes PDF/A-3; T44 proves it.
- [x] **T38 · Projects** (SPEC-tasks §3, §5, §9). Built 2026-12-23.
  - Name, description, members, optional customer, and a status: active, done or archived.
  - Only Owners and Managers create and change them (`projects:manage`). Employees see the ones they belong to.
  - Exports, deleting a person or a customer, and a section in the staff notice.
  - What needs tasks came with T39: counting open tasks, `PROJECT_HAS_TASKS`, `PROJECT_DONE`, and what happens to the tasks of someone taken off a project.
- [x] **T39 · Task list** (SPEC-tasks §4 to §6). Built 2026-12-23.
  - Create, edit and filter, within 300 ms (p95) with 10,000 tasks.
  - Matches the permission matrix. Nobody gets a task they can't open.
  - A notification when a task is assigned.
- [x] **T40 · Kanban** (SPEC-tasks §7). Built 2026-12-23.
  - `@dnd-kit/core` 6.3.1, with its DEP-3 review. By drag, by keyboard and through a menu.
  - Moving a card updates the task's status. Cards sort by due date and priority.
- [x] **T41 · Comments** (SPEC-tasks §8), with notifications. Built 2026-12-23.
  - Authors change and delete their own. Owners and Managers can delete anyone's, which the security log shows.
  - The rules of customer notes, with one component for both.
  - In the exports and the staff notice, and "A former member" once the author is deleted.
- [x] **T42 · Quotes** (SPEC-sales §3, §4, §7). Built 2026-12-24.
  - Line items, with totals calculated on the server by `jurisdiction` (INP-4).
  - Draft, sent, accepted, rejected and expired. Sending assigns the number and locks the quote.
  - The company's country locks with its first quote, and the number format with its first sent one.
  - In the exports, the staff notice and the deletion of a customer: accepted quotes stay as long as the law says.
- [x] **T43 · Invoices** (SPEC-sales §5, §7, §8, §10 to §12). Built 2026-12-24.
  - Convert a quote into an invoice.
  - Gapless numbering, assigned at issue inside a transaction.
  - The required-field check blocks issuing. VAT rates by the day of supply.
  - A review page first. Issuing is refused if anything the invoice prints has changed since then.
  - Issued invoices are locked, in the database too, with encrypted copies of the company's details.
  - "Aktiebolag" and "Seat" on the Swedish company page.
  - The confirmation for customers in another country, and the notice about German e-invoices.
  - Kept as long as the law says, then deleted by the nightly job.
- [x] **T44 · Invoice and quote PDFs** (SPEC-sales §9). Built 2026-12-24. Measuring one on Hostinger waits for the first deploy.
  - First: one PDF/A-3b file made with PDFKit passes veraPDF. If it doesn't, the choice goes back to the owner.
  - PDFKit's DEP-3 review, and the two Noto Sans font files.
  - In EN, SV or DE, with logo, exemption notes and F-skatt. Every required field is found in the file (app.md §12, criterion 3).
  - Made once, stored encrypted, and served only through its route.
  - Characters the PDF's fonts lack are marked while typing, and stop sending and issuing.
  - In the exports, and deleted with their documents.
  - Generated in under 3 s with 100 lines.
- [ ] **After the first deploy: measure a PDF on Hostinger.** One invoice with 100 lines has to be ready within 3 s (SPEC-sales §9).
- [x] **T45 · Payments and cancellation invoices** (SPEC-sales §6). Built 2026-12-25.
  - Mark as paid, with the day the money arrived, and undo it.
  - Overdue invoices, with one notification each from the nightly job.
  - Cancellation invoices with their own number, referencing the original. Owners only, with a fresh 2FA code.
  - "To repay" when the invoice was already paid.

### Checkpoint F
- [x] Type check, lint, tests and build pass on `test/checkpoint-f`. CI on `main` was red once in this phase, after T41's merge: a real bug, fixed on this branch.
- [x] Phase 6's acceptance criteria (app.md §5) are met. So is deleting a customer who has invoices, open since T28. What waits for something else:
  - income from paid invoices, by month: T51 (its data is built and tested)
  - a customer's history tab: T55
  - measuring a PDF on Hostinger: after the first deploy
- [x] The security rules phase 6 touches meet their Done when lines. LOG-2 didn't, in the whole app: a failed query's values were logged. Fixed, with tests (security_Rules.md, Report). Two missing proofs are now written: restoring a cancelled invoice from a backup, and script text in a cancellation.
- [x] The owner reviews (approved 2026-12-25)
- **Security pass 2** still runs before the first deploy. The owner decides when that is.

## Phase 7: calendar, finance
- [x] **T46 · Specs:** `SPEC-calendar` (free libraries only) and `SPEC-finance`, approved by the owner on 2026-12-25 ("Approve both"), with the recommendations for all 9 open questions. This covers the GEN-2 items in SPEC-calendar §12 and SPEC-finance §13 (chat.md). Neither needs a new package.
- [x] **T47 · Appointments** (SPEC-calendar §3 to §6, §8 to §11). Built 2026-12-25.
  - Create, edit and delete. An Employee only where they're the only person.
  - Stored in UTC, shown in the company's time zone, with both clock changes tested.
  - Warnings for double-booking and approved leave, with **Save anyway**.
  - A week as a list grouped by day, at every width. The three notifications.
  - Exports, deleting a person or a customer, the two-year deletion, and a section in the staff notice.
  - The impact assessment for leave is looked at again (COMPLIANCE.md §6).
- [x] **T48 · Day and week views** (SPEC-calendar §7), responsive and correct in RTL. Built 2026-12-25.
  - The hour grid, with overlaps side by side, public holidays and the mark for double-booking.
  - Lists on phones. A week within 300 ms (p95) with 20,000 appointments.
- [x] **T49 · Staff view** (SPEC-calendar §7 and §8). Built 2026-12-25.
  - One column per employee.
  - Approved leave shown as "Absent", for colleagues from the current week on.
- [x] **T50 · Expenses** (SPEC-finance §3 to §7, §9 to §12). Built 2026-12-26.
  - Receipt upload with the full INP-5 checks: file content, size limits, image metadata stripped, private storage, encrypted. PDFs only as a download.
  - Employees submit their own expenses. Owners and Managers approve, reject, cancel and mark as paid back (`expenses:approve`).
  - The VAT inside an amount and the limits for small receipts, in `jurisdiction`.
  - An expense locks the company's country. The two notifications.
  - Exports, deleting a person, how long expenses are kept, and a section in the staff notice.
  - Still open: a photo from a real iPhone, which only the owner can check.
- [x] **T51 · Monthly overview** (SPEC-finance §8). Built 2026-12-26.
  - Income from paid invoices against approved expenses, with profit per month, without VAT.
  - Our own SVG chart, and a table with the same numbers.
  - GitHub's checks run in three parts at once, since one job had come close to its time limit (SPEC-platform §9).
  - Tests set on a fixed day no longer fail once that day has passed.
- [ ] **At the first deploy: upload a 5 MB receipt on Hostinger** (SPEC-finance §20).

### Checkpoint G and security pass 3
- [x] Every INP rule passes (money, PDFs and uploads), and the result is in the security_Rules.md Report. Done 2026-12-26 as security pass 3, over every rule. INP-4 and INP-5 pass for the first time. Four small gaps were fixed, each with a test that failed first.
- [x] Type check, lint, tests and build pass on `test/checkpoint-g`.
- [x] Phase 7's acceptance criteria (app.md §5) are met. What waits for something else:
  - a receipt photo from a real iPhone: the owner
  - uploading a 5 MB receipt on Hostinger: after the first deploy
- [x] The owner reviews (approved 2026-12-26)
- **Security pass 2** still runs before the first deploy. The owner decides when that is.

## Phase 8: insights
- [x] **T52 · Spec:** `SPEC-insights`, approved by the owner on 2026-12-26 ("Approve it"), with the recommendations for all 4 open questions. No GEN-2 item, no new packages.
- [x] **T53 · Dashboard** (SPEC-insights §3, §4 and §7), in two pull requests:
  - [x] **First, a faster start:** data asked for next to the code, and what the first page doesn't need loaded later. Every page gets faster. The first load gets a size limit. (SPEC-platform §8.7)
  - [x] **Then the dashboard:** what's waiting, my tasks, today's appointments, and for Owners and Managers the month's income and the open invoices. An Employee's answer from the server has nothing else.
  - A test in CI: its content within 2.5 s on a first visit on Slow 4G. It's reached: 1.5 to 1.8 s at 390 px and 1.6 s at 1440 px, measured locally.
- [x] **T54 · Reports** (SPEC-insights §5), for Owners and Managers:
  - income over the last 12 months, as a chart and a table
  - the ten customers with the most income this year, without naming deleted ones
  - open invoices by age, from the due date
  - The sums agree with the monthly overview and the dashboard.
- [x] **T55 · Customer history** (SPEC-insights §6):
  - The tabs **Notes** and **History** on the customer's page.
  - One timeline of quotes, invoices, appointments and notes, 20 at a time, with what's coming up on top. An Employee sees the appointments and notes.
  - The website's text about the dashboard and reports is checked against what was built (SPEC-website §5).

### Checkpoint H
- [x] Type check, lint, tests and build pass on `test/checkpoint-h`.
- [x] Phase 8's acceptance criteria (app.md §5, SPEC-insights §18) are met, and each abuse in SPEC-insights §12 has its test. What waits for something else:
  - the pages' speed on Hostinger: after the first deploy
- [x] The dashboard's, the reports' and the history's figures agree with a second calculation on random data.
- [x] Each kind of page was opened as every role that has it, on a desktop and a phone screen, with all four languages covered. Two faults were found and fixed: Settings was still an empty page, and the Swedish staff privacy notice was too wide on a phone.
- [x] The owner reviews (approved 2026-12-30)
- **Security pass 2** still runs before the first deploy. The owner decides when that is. Before it: update `minimatch` (security_Rules.md, "Between passes").

## Phase 9: launch
- [x] **T24d · The demo company** (SPEC-website §9, option B). Approved 2026-12-14 as a login change (GEN-2), with an AUTH-4 exception and a new RATE-1 limit.
  - **Try the demo** opens `/demo`, which explains it and asks for Sweden or Germany. The website shows the button only from this task on.
  - `POST /api/demo` (public, CSRF): 3 per hour per IP and 50 demo companies at once. It copies that country's demo company from the seed, with dates moved to today, and signs the visitor in as its Owner, without a password or 2FA.
  - In a demo company no email leaves, the account settings can't change, nobody can be invited, and a banner says when it's deleted. A job deletes demos after 2 hours.
  - `demo_started`, `demo_refused` and `demo_deleted` are logged. The TEN-1 sweep includes a demo company. `POST /api/demo` joins SPEC-platform §5.2, and `companies.is_demo` joins COMPLIANCE.md.
  - Tests for each abuse case in SPEC-website §9.4.
  - After the first deploy: the 10-minute clean-up job in hPanel (SPEC-privacy §11, step 5), and how long starting a demo takes there.
- [ ] **T56 · Performance and accessibility.**
  - Seed 10,000 customers and 10,000 invoices.
  - API p95 under 300 ms, dashboard main content under 2.5 s on 4G, PDF under 3 s.
  - A WCAG 2.2 AA audit using the accessibility-engineering skill.
- [ ] **T57 · Security pass 4.**
  - Full review against REV-1, using code-review-and-quality and security-and-hardening.
  - OWASP ZAP baseline scan.
  - `gitleaks git` over the full history.
  - `pnpm audit` and knip.
  - The Report gets filled in.
- [ ] **T58 · Demo polish.**
  - Demo seed data for an SE and a DE company. The demo company (T24d) copies it, so it shows there too.
  - A README with screenshots, the architecture and the security approach, written up for the CV with the humanizer skill.
- [ ] **T59 · Production launch,** with the owner's approval.
  - Run the shipping-and-launch checklist.
  - Pick the domain, set the environment variables and cron jobs in hPanel.
  - Test a backup restore.
  - Write the rollback plan.

### Checkpoint: V1 done
- [ ] app.md §12 success criteria are all met

## Phase 10: the paid service (after V1)
*Owner's request (29 November 2026): companies pay for their accounts and get their own subdomain, so the CV shows a complete service. Payments run in Stripe's test mode, so the whole flow works with no real money (plan.md Open question 5).*

- [ ] **T60 · Spec: `SPEC-billing`.**
  - Plans and what each one includes.
  - The trial, payment, grace period and suspension rules.
  - The data kept (no card data ever touches the app; Stripe Checkout holds it).
  - **GEN-2 approvals:** Stripe as a new third-party service, and the webhook endpoint.
  - Threat model.
  - Owner approval.
- [ ] **T61 · The operator console.**
  - A separate admin area for running the service: the list of companies, their plan and status, and suspending or reactivating one.
  - It never shows a company's own data (TEN-1).
  - MFA and re-authentication required (ADM-1…3, AUTH-4).
  - Every action is in the security log.
- [ ] **T62 · Subscriptions with Stripe (test mode).**
  - The company Owner picks a plan, pays through Stripe Checkout, and manages it in Stripe's customer portal.
  - Signed webhooks keep each company's status up to date, and replays are refused.
  - An unpaid or cancelled company becomes read-only, then suspended, on the spec's schedule. Its data is never deleted without the privacy module's rules.
  - **Tests:** every webhook event, bad signatures, out-of-order events, and access in each status.
- [ ] **T63 · Spike: subdomains.**
  - Check what Hostinger supports for wildcard subdomains and their SSL.
  - Subdomains work for free locally, because browsers send `*.localhost` to this computer (`nordvik-lund.localhost`).
  - A public subdomain needs a domain of our own. That costs money, so it's the owner's decision (plan.md Open question 6).
- [ ] **T64 · A subdomain per company.**
  - `<workspace>.<domain>` opens that company's sign-in and app, through the tenant resolver from T17.
  - Each subdomain gets its own cookies and its own Origin check (SES-1, SES-3).
  - Old `/c/<workspace>` addresses redirect to the subdomain.
  - **Tests:** the same cross-company sweep as T18a, run on subdomains.
- [ ] **T65 · Security pass 5: the service.**
  - Tenant isolation, billing and webhooks, the operator console and subdomains, reviewed in full.
  - The result goes in the security_Rules.md Report.

### Checkpoint: the paid service
- [ ] A new company can sign up, pay (test mode), invite employees with roles, and work in its own subdomain or workspace address
- [ ] The owner reviews
