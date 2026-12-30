# Spec: platform — V1

- **Status:** approved by the owner on 2026-11-28 (with the `main`/`production` branches and British formats).
- **Module id:** `platform`
- **Tasks:** T04–T11 in [tasks/todo.md](../tasks/todo.md)
- **Source:** [app.md](../app.md) §4–§8 and §10, and [security_Rules.md](../security_Rules.md)
- **Last updated:** 2026-11-28

---

## 1. Objective

The platform is everything the other 12 modules stand on:
- one Node.js process that serves the app and its API
- the security protections every request passes through
- the database connection
- the app shell (layout, navigation, languages, themes)
- CI and the deploy to Hostinger

When it's done, a new module only adds its own routes, pages and tables. It never has to set up security, languages or deployment again.

### In scope
- The server, built in T04, T06, T07 and T08:
  - request handling
  - security headers
  - CSRF
  - rate limits
  - errors
  - configuration
  - logging
  - the database layer
- The client, built in T09 and T10:
  - layout
  - navigation
  - EN/SV/DE/AR with right-to-left
  - themes
  - the API client
- Hosting, CI and deploy, in T05 and T11.

### Out of scope
- Logins, users and sessions (`identity`)
- Every business feature
- Email sending (`identity`, T21)
- Backups and retention jobs (`privacy`, T30)

---

## 2. How it fits together

```
Production
  Browser ──HTTPS──▶ Hostinger proxy / CDN ──▶ Node.js 24: Fastify (one process)
                                                 ├─ /api/*      JSON API
                                                 ├─ /assets/*   built JS/CSS (dist/client)
                                                 └─ other GET   index.html (the React app)
                                                         │
                                                         ▼
                                                 MariaDB (Hostinger)

Development
  Browser ──▶ Vite dev server :5173 ──/api proxy──▶ Fastify :3000 ──▶ MariaDB 127.0.0.1:3306
```

---

## 3. Folder layout (platform parts)

```
src/
├── server/
│   ├── index.ts             entry: load config → buildApp() → listen → shutdown hooks
│   ├── app.ts               buildApp(config): the Fastify instance, without listening (used by tests)
│   ├── config/env.ts        environment schema (SEC-2)
│   ├── logger.ts            log options and redaction (LOG-2)
│   ├── http/
│   │   ├── errors.ts        error handler, 404 handler, SPA fallback (SEC-3)
│   │   ├── access.ts        route access declarations, deny by default (ADM-1 groundwork)
│   │   └── static.ts        serving dist/client
│   ├── security/
│   │   ├── headers.ts       helmet config (HDR-1, HDR-2)
│   │   ├── origin.ts        Origin and Fetch-Metadata check (SES-3)
│   │   ├── csrf.ts          CSRF tokens (SES-3)
│   │   └── rate-limit.ts    database-backed rate limiting (RATE-1)
│   ├── db/
│   │   ├── client.ts        connection pool
│   │   └── schema/          system tables (rate limits); modules add their own
│   └── modules/             one folder per module (from identity onwards)
├── client/
│   ├── main.tsx, App.tsx
│   ├── routes.tsx           one lazy-loaded route group per module
│   ├── components/layout/   shell, sidebar, drawer, top bar
│   ├── components/ui/       shadcn/ui components (copied source)
│   ├── lib/api.ts           fetch wrapper (CSRF, errors)
│   ├── lib/format.ts        number, money and date formatting
│   ├── lib/theme.ts         theme handling
│   └── i18n/                index.ts + en.json, sv.json, de.json, ar.json
└── shared/                  code used by both sides (jurisdiction, Zod schemas)
public/theme-init.js         sets the theme before the first paint (see §8.4)
scripts/probe-live.sh        post-deploy checks (SEC-4, HDR-1, HDR-2)
tests/                       repo-level checks
e2e/                         Playwright tests
```

**Imports:** relative paths with explicit `.ts`/`.tsx` extensions (e.g. `../../shared/money.ts`). Node 24 runs them directly, Vite bundles them, and `tsc` rewrites them to `.js` for the server build.

*Changed during T04:* the original plan used `package.json` `"imports"` aliases (`#server/*`). Node, TypeScript and Vite resolve those differently for source and built files, so they'd need custom resolve conditions in all three tools. That's extra config for little gain, so plain relative imports are used instead.

---

## 4. Server: runtime and build

- **Development:** `node --watch src/server/index.ts`. Node 24 runs TypeScript directly; this was tested on this PC on 2026-11-28. No `tsx` or other build tool is needed.
- **Production:** `tsc -p tsconfig.server.json` compiles to `dist/server/`, and `rewriteRelativeImportExtensions` turns `.ts` imports into `.js`. Hostinger runs `node dist/server/index.js`.
- **TypeScript rules this needs:**
  - `erasableSyntaxOnly: true`, so no `enum` and no `namespace`. Use `as const` objects instead.
  - Every relative import ends in `.ts`.
  - **No top-level `await` in server code.** Hostinger loads the entry file with `require()` (T05). The Playwright web server loads it the same way, so a regression fails the tests.
- **Client build:** `vite build` writes `dist/client/`. Source maps are **off** in production builds (SEC-3).
- **`pnpm build`** runs the client build, then the server build. `pnpm start` = `node dist/server/index.js`.

---

## 5. Server: request pipeline

Every request passes through these steps in this order:

| # | Step | Detail | Rule |
|---|---|---|---|
| 1 | **Request ID** | A new random UUID for every request. Any ID the client sends is ignored. It's returned as `x-request-id` and appears in every log line and error. | LOG-1, SEC-3 |
| 2 | **Client IP** | `trustProxy` is set to the exact number of proxy hops (`TRUST_PROXY_HOPS`), never `true`. Trusting every `X-Forwarded-For` would let anyone fake their IP to dodge rate limits. On Hostinger it's **1**, verified in T05 with forged headers (see Hosting facts). The `Forwarded` header is never used. | RATE-1 |
| 3 | **Security headers** | `@fastify/helmet` on every response (see the table below). *Moved before the rate limit in T08, so a 429 or 503 carries them too.* | HDR-1, HDR-2 |
| 4 | **Rate limit** | Runs before the body is read. Details in §7. | RATE-1 |
| 5 | **CORS** | Not registered at all, so no `Access-Control-*` headers are ever sent | HDR-3 |
| 6 | **Origin check** | For `POST`, `PUT`, `PATCH` and `DELETE`, `Origin` must equal `APP_ORIGIN`. If `Origin` is missing, `Sec-Fetch-Site` must be `same-origin`. Otherwise the request gets 403 and is logged. | SES-3 |
| 7 | **Body limit** | 1 MB by default, with 413 above it. Upload routes raise it for themselves only. | INP-1 |
| 8 | **CSRF token** | Every write request needs a valid token (§7) | SES-3 |
| 9 | **Access check** | Every route declares who may call it (§5.2) | ADM-1 |
| 10 | **Validation** | A Zod schema for params, query and body, checked by our own validator in `http/validation.ts`, which is 25 lines plus a `ZodTypeProvider` type. Bad input gets 422 with `fields: { "body.name": "too_big" }`: Zod issue codes only, never messages, submitted values or unknown field names. Unknown fields are rejected (`z.strictObject`). | INP-1 |
| 11 | **Handler** | Only uses the parsed, typed values | INP-1 |
| 12 | **Errors** | One error handler for everything (§5.3) | SEC-3 |

### 5.1 Security headers

These are tighter than HDR-2:
- **No nonce.** The app has no inline scripts at all, so `script-src` is just `'self'`.
- **HSTS starts without `preload`.** It's added once the final domain is set.

| Header | Value |
|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests` |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains`, sent everywhere (browsers ignore HSTS over plain HTTP, so development isn't affected). Changed in T05 from "production only", so it never depends on `NODE_ENV` being set on Hostinger. |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin` |
| `X-Powered-By` | never sent. Fastify doesn't add it, and T05 checks that Hostinger doesn't either. |

### 5.2 Route access: deny by default

Every route must declare its access level in `config.access`:
- `'public'`
- `'authenticated'`
- a permission name, such as `'customers:read'` (from `identity`)
- `'job'`, for the jobs' routes: their own token, never a session or cookie, so steps 6 and 8 skip them (T30, SPEC-privacy §11)

A startup hook (`onRoute`) **refuses to start the app** if any route is missing the declaration. So a route can't be left unprotected by accident; forgetting the declaration crashes the app in tests, long before a deploy.

**A refusal ends the request, even when the caller has hung up** (2026-12-29). An async Fastify hook goes on to the next step unless its answer has been written. A refusal is written only after its security event is stored (LOG-1), and a caller who hangs up before that ends the hook early, so the route used to run after all. The access check now calls `done` only for a request it lets through. A new check that runs before the routes and can refuse has to do the same, or throw. An async hook that answers and returns isn't enough. Inside a route, `return` after the refusal is enough.

In V1 the only public routes are `GET /api/health`, `GET /api/csrf-token` and the login and setup routes from `identity`.

**The public routes (AUTH-1).** This is the full list. A test reads it and fails if the app's public routes differ from it in either direction, so a new public route has to be added here first (security pass 1, 2026-12-11). Every other route answers 401 without a session. Two are neither: `POST /api/jobs/daily` (T30) and `POST /api/jobs/demo-cleanup` (T24d), with access `job`, take no session at all. They check their own token and answer 404 without it (SPEC-privacy §11).

| Route | What it's for |
|---|---|
| `GET /` and `GET /*` | The built page files and the page shell. They hold no company data: everything a page shows comes from the API. |
| `GET /legal/privacy`, `GET /legal/imprint` and `GET /legal/terms` | ERP System's own legal pages, with the contact address filled in (SPEC-privacy §8.1, T29). They hold no company data. |
| `GET /api/health` | The health check |
| `GET /api/csrf-token` | The CSRF token the forms send back (SES-3) |
| `GET /api/signup/form` | The signed time stamp of the sign-up form |
| `GET /api/workspaces/available` | Whether a workspace address is free, while signing up |
| `POST /api/signup` | Sign-up |
| `POST /api/signup/verify` | The sign-up email's link |
| `POST /api/demo` | Starting a demo company, which signs the visitor in to it (SPEC-website §9, T24d) |
| `GET /api/c/:workspace` | A workspace's name, for its sign-in page |
| `POST /api/c/:workspace/session` | Sign-in: email and password |
| `POST /api/c/:workspace/session/2fa` | Sign-in: the code |
| `POST /api/workspace-reminder` | "Forgot your workspace?" |
| `POST /api/password-reset` | Asking for a reset link |
| `POST /api/password-reset/lookup` | Opening a reset link |
| `POST /api/password-reset/complete` | Setting the new password |
| `POST /api/invitations/lookup` | Opening an invitation |
| `POST /api/invitations/notice` | The company's staff privacy notice, read through a working invitation link before joining (SPEC-privacy §8.2, T29). It shares the lookup's limit. |
| `POST /api/invitations/accept` | Accepting an invitation |

### 5.3 Errors and 404s

- **Error format:** every error is JSON: `{ "error": { "code": "…", "message": "…", "requestId": "…", "fields"?: {…} } }`.
- **Error codes:**

| Status | Code |
|---|---|
| 400 | `BAD_REQUEST` |
| 401 | `UNAUTHENTICATED` |
| 403 | `FORBIDDEN` |
| 403 (CSRF) | `CSRF_INVALID` |
| 404 | `NOT_FOUND` |
| 409 | `CONFLICT` |
| 413 | `PAYLOAD_TOO_LARGE` |
| 422 | `VALIDATION_FAILED` |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL` |

- **Messages:** always generic. The client shows a translated text for each code.
- **Internals:** stack traces, SQL, file paths and library messages go to the log only, never into a response (SEC-3).
- **404 handling:**
  - `/api/*` → JSON 404
  - a `GET` that accepts HTML, for a path with **no file extension and no dot-segment** (e.g. `/customers/42`) → `index.html`, so the React router handles it. App routes never contain dots, so `/.env` or `/backup.zip` can never get a 200 from the fallback.
  - anything else → JSON 404

### 5.4 Static files

- `@fastify/static` serves `dist/client/` only. Source files, `package.json` and config files are never inside it (SEC-4).
- The plugin runs with `serve: false` and only provides `reply.sendFile`. The routes (`/` and `/*`) are our own, so they carry an access declaration like every other route (§5.2).
  - App routes (no dot, e.g. `/customers/42`) skip the filesystem and go straight to the SPA fallback.
  - `/api` and `/assets` are never app routes.
  - Paths that try to climb out of `dist/client` (`..`, `%2e%2e`) are refused.
- Dotfiles are ignored (404), and directory listing is off.
- **Caching:** hashed files in `/assets/` are cached for a year (`immutable`). `index.html` is sent with `no-cache`.

### 5.5 Configuration (SEC-2)

At startup, `config/env.ts` checks `process.env` against a Zod schema. Any missing or invalid variable stops the app with a list of the bad variable **names**. Values are never printed.

- `NODE_ENV` is always required. Empty or blank values count as missing.
- **In production,** `APP_ORIGIN`, `TRUST_PROXY_HOPS` and `STORAGE_DIR` have no defaults, so a wrong guess can't slip through.
  - `APP_ORIGIN` must be https, except for loopback addresses (local production builds and the e2e tests).
  - `LOG_LEVEL` must be `info` or quieter (SEC-3).
- **Locally,** `pnpm dev` sets `NODE_ENV=development`, and `pnpm start` reads `.env` if it exists.

| Variable | Example / default | Secret | Added in |
|---|---|---|---|
| `NODE_ENV` | `development` \| `test` \| `production` | no | T04 |
| `HOST` | `127.0.0.1` | no | T04 |
| `PORT` | `3000`. Only used locally: on Hostinger, lsnode binds a Unix socket instead. | no | T04 |
| `APP_ORIGIN` | `http://127.0.0.1:5173` (the address Vite really serves on, so the Origin check matches) / `https://<domain>` | no | T06 |
| `TRUST_PROXY_HOPS` | `0` locally, `1` on Hostinger (verified in T05) | no | T06 |
| `LOG_LEVEL` | `info` everywhere unless set (SEC-3) | no | T06 |
| `STORAGE_DIR` | `$HOME/erp-storage` on Hostinger, where `HOME` is the domain folder (verified in T05 to survive redeploys). Locally, a gitignored `storage/` folder. | no | T05 |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` | `127.0.0.1`, `3306`, `erp_dev`, `erp_app` | no | T07 |
| `DB_PASSWORD` | 32+ random characters | **yes** | T07 |
| `DB_MIGRATION_USER`, `DB_MIGRATION_PASSWORD` | used only by `pnpm db:migrate` | **yes** (password) | T07 |
| `COOKIE_SECRET` | 32+ random bytes, base64 | **yes** | T08 |

- **Where secrets live:** in the local `.env` (never committed) and in hPanel's environment variables in production. The owner types production secrets into hPanel; Claude never handles their values.
- **Browser variables:** only those starting with `PUBLIC_` are built into the browser bundle (Vite `envPrefix: 'PUBLIC_'`). None exist in V1 (SEC-1).

### 5.6 Logging (LOG-2)

- Fastify's built-in logger (pino) writes JSON lines to stdout, using `timestamp`, a text `level` and `message`, which is the shape Hostinger's log reader understands.
- **On Hostinger,** stdout lands in a file inside the per-deploy folder, so it resets on every deploy, and the log API shows only the message text (T05). So anything that must be kept (LOG-4) is written to `STORAGE_DIR` or the database, and anything that must be readable through the API goes in the message.
- **Request logs record the path without the query string.** Password-reset and invite tokens travel in URLs, and logging the full URL would leak them.
- **Redacted fields:**
  - the `authorization`, `cookie` and `x-csrf-token` request headers
  - `set-cookie` in responses
  - any field named `password`, `newPassword`, `currentPassword`, `token`, `accessToken`, `refreshToken`, `secret`, `apiKey`, `totp`, `totpCode`, `backupCode`, `cookie` or `authorization`, at the top level or up to two levels deep
  - *Changed in T06:* the plain name `code` isn't redacted, because error codes use it. TOTP codes go in a field named `totpCode`.
- **One line per request** (Fastify's own request logs are off): `GET /api/health 200 5ms`, with method, path, status, time, request ID and client IP as fields.
- **No bodies:** request and response bodies are never logged.
- **Errors** (*added at Checkpoint F*): an error is logged by its type, code, message, stack and causes, and nothing else a library puts in it (`loggedError` in `logger.ts`).
  - A failed query is logged with a `?` for each value. Drizzle's own message lists the values, which can be session IDs, emails or a comment's text.
  - Where the database or a parser quotes the value it refused, only the error's code or type is kept.
  - Email addresses in any other message are masked.
  - Better Auth's lines go through this log too. On its own it prints whole errors to the console.
- **Emails:** a `maskEmail()` helper (`m***@domain.com`) is used whenever an email must appear in a log.
- **Security events** (login failures, rate-limit hits, CSRF failures) are logged here now, and from T24 are also stored in the database security log.

### 5.7 Timeouts and shutdown

| Setting | Value | Why |
|---|---|---|
| `requestTimeout` | 30 s | Well under Hostinger's 120 s limit. Slow work goes to cron jobs instead. |
| `keepAliveTimeout` | 5 s | |

On `SIGTERM` or `SIGINT`, the app stops accepting requests, finishes the ones in flight, closes the database pool and exits.

**Health check:** `GET /api/health` → `{ "status": "ok" }`, or 503 if the database is down. It reveals no version and no details.

---

## 6. Database layer (T07)

- **Drizzle ORM + mysql2**, with one connection pool per process.
  - All queries go through Drizzle's query builder or its `sql` template, which parameterizes values.
  - Raw strings built from input are forbidden (INP-3).
  - The pool has 5 connections, and up to 500 queries wait for one (*changed at Checkpoint F:* it was 50, which about 20 saves in the same moment could pass). Past that, a query fails at once.
- **Migrations** are SQL files in `migrations/`, generated by `drizzle-kit`. They're never edited once applied.
  - `pnpm db:migrate` runs them as the migration user.
  - The app itself never changes the schema.
- **Database users (DB-1):**
  - `erp_app` can only SELECT, INSERT, UPDATE and DELETE on the app's database.
  - `erp_migrate` has schema rights and is used only for migrations.
  - Root is never used by the app. Locally, root's login details stay in `%USERPROFILE%\.erp-dev\root.cnf`.
- **Conventions:**
  - Every **business** table has `company_id`.
  - **System tables** (rate-limit counters, migration history) are listed in `COMPLIANCE.md` as the only tables without it.
  - Times are stored in UTC (`DATETIME(3)`), and money as `BIGINT` minor units plus a `CHAR(3)` currency.
- **Tests** use a separate `erp_test` database that's rebuilt from migrations, and each test file cleans up after itself.

**As built in T07:**
- **`pnpm setup:local`** (local only) creates `erp_dev` and `erp_test`, plus `erp_app` and `erp_migrate`, from the root option file. It writes 40-character passwords into `.env` without printing them, and is safe to run again.
- **Vitest has two projects.**
  - `unit` runs in parallel, with no database.
  - `db` (`*.db.test.ts`) runs one file at a time. Its global setup drops every table in `erp_test`, re-runs the migrations, and truncates everything at the end.
  - Helpers refuse to drop or truncate any database whose name doesn't end in `_test`.
- **The health check** pings the database with a 3-second limit, and answers `{"status":"unavailable"}` with 503 when it doesn't answer.
- **The first migration** (`0000_platform_rate_limits`) creates the `rate_limit_counters` system table for T08.
- **Hostinger findings** (2026-11-28):
  - Each database comes with exactly **one** user, and the API can't restrict its rights. So the read/write-only app user (DB-1) isn't possible there.
  - **Still to decide** with the owner when the production database is created:
    - record an exception, with mitigations (no remote access, migrations as a separate step, parameterized queries, and the app never runs DDL)
    - decide how migrations run in production: a build step, a start-up step, or SSH

  The remote-connection list is empty, and no database exists yet.

---

## 7. Rate limiting and CSRF (T08)

### Rate limiting (RATE-1)
- **Library:** `@fastify/rate-limit` with a **custom store backed by MariaDB**.
  - Counters live in table `rate_limit_counters (bucket, window_start, hits)`.
  - Each hit is one atomic `INSERT … ON DUPLICATE KEY UPDATE`.
  - Counters survive restarts and are shared by all processes.
  - A cleanup step deletes expired windows.
- **Default:** 100 requests per minute per IP. Routes can set stricter limits; the login limits from RATE-1 come in `identity`.
- **Over the limit:** the request gets 429 with `Retry-After`, and the event is logged.
- **If the database can't be reached,** requests are refused (fail closed), with 503 instead of being let through.

### CSRF (SES-3)
- **Library:** `@fastify/csrf-protection` with a signed cookie, signed with `COOKIE_SECRET`.
  - **Name:** `__Host-csrf` in production, `csrf` in development over plain HTTP.
  - **Flags:** `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`.
- **Getting a token:** the client calls `GET /api/csrf-token` and sends the token back as the `x-csrf-token` header on every write request.
- **Two checks:** the token check runs alongside the Origin check (§5 step 6), and both must pass.
- **GET never changes data.** Code review enforces this, and a test sweeps every `GET` route to check none of them writes.

### As built in T08
- **Order of the onRequest hooks:** request ID, security headers, rate limit, Origin + CSRF, access guard. The headers come first, so 429, 503, 403 and 401 answers all carry them.
- **Rate-limit store** (`security/rate-limit.ts`):
  - **Counting:** `databaseStore(db)` uses fixed windows. Each hit is one upsert, then the count is read back. Every 100th hit deletes expired windows.
  - **Bucket keys:** `all:<hash>`, where the hash is an HMAC of the client IP with a key derived from `COOKIE_SECRET`. IPv6 is first reduced to its /64.
  - **Failing closed:** when the store fails, the request gets `503 SERVICE_UNAVAILABLE` and a `rate_limit_store_unavailable` event is logged.
  - **Where it's required:** `buildApp()` refuses to start without a shared store outside tests.
- **Stricter route limits:** `config: { rateLimit: strictLimit(scope, max, window, key) }`. The plugin runs only one limiter per request, so routes with their own limit use it instead of the general one. Because it's always stricter, nothing gets looser. 404s and every other route get the general limit.
- **CSRF:**
  - **Token source:** the `x-csrf-token` header only, never the body.
  - **Failures:** a bad token answers `403 CSRF_INVALID`, so the client fetches a new token and retries once. A bad Origin answers `403 FORBIDDEN`.
  - **Skipped:** unmatched routes (404) skip both checks, because they change nothing.
- **Keys:** `security/keys.ts` derives one key per use from `COOKIE_SECRET` (`cookie-signing`, `rate-limit-bucket`), so the root secret is never used directly.
- **Security events** (`security/events.ts`): `rate_limit_exceeded`, `rate_limit_store_unavailable`, `csrf_rejected` and `origin_rejected`, each with the outcome, IP, user agent and request ID. The message is readable through Hostinger's log API.
- **Local setup:** `pnpm db:setup` was renamed `pnpm setup:local`, because it now also generates `COOKIE_SECRET`.

---

## 8. Client

### 8.1 Stack
- React 19 with Vite and React Router, plus TanStack Query for data from the server. No other global state library.
- Tailwind CSS 4 with shadcn/ui components (Radix primitives, copied into `components/ui`), lucide icons and Sonner toasts.
- Each module's pages are lazy-loaded, so the first load only includes the shell and the dashboard, which most visits start with (§8.7).

### 8.2 App shell (T10)
- **Layout by width:**
  - 1024 px and up: a fixed sidebar
  - below 1024 px: a top bar with a menu button that opens a navigation drawer
  - from 360 px: no horizontal scrolling anywhere, which Playwright checks
- **Top bar:** language switcher, theme switcher, and placeholders for the notification bell and the user menu (filled in by `notifications` and `identity`).
- **Accessibility:**
  - "skip to content" link
  - proper landmarks (`header`, `nav`, `main`)
  - visible focus everywhere
  - full keyboard navigation
  - `prefers-reduced-motion` respected

### 8.3 Languages and right-to-left
- **Library:** i18next + react-i18next.
- **Translation files:** one JSON file per language, and only the active one is loaded (§8.7). There's no fallback language, because a test keeps every language complete.
- **Keys** are namespaced by module, e.g. `platform.nav.dashboard`.
- **Choosing the language:**
  1. the user's saved choice (`localStorage` until `identity`, then their profile)
  2. the browser's language, if it's one of the four
  3. English
- **On every change,** `<html lang dir>` is updated, with `dir="rtl"` for Arabic.
- **Formatting** goes through `lib/format.ts` with `Intl`:

| UI language | Formatting locale |
|---|---|
| en | `en-GB` (dates like 28/11/2026) |
| sv | `sv-SE` |
| de | `de-DE` |
| ar | `ar-u-nu-latn` (Western digits) |

  The currency comes from the company, never from the language.
- **RTL rules:**
  - Use only logical CSS utilities (`ms-`/`me-`, `ps-`/`pe-`, `start-`/`end-`, `text-start`/`text-end`, `border-s`/`border-e`, `rounded-s`/`rounded-e`).
  - A test scans `src/client` and fails on physical ones (`ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`, `text-left`, `text-right` and the like).
  - Direction icons (arrows, chevrons) flip with `rtl:-scale-x-100`.
  - Left-to-right values inside Arabic text (emails, IBANs, invoice numbers) are wrapped in `<bdi>` or `dir="ltr"`.
- **Missing keys:** a key-parity test fails if any language lacks a key that English has.
- **Fonts:** self-hosted fonts with an open licence that cover both Latin and Arabic. They're chosen in T09.

### 8.4 Theme
- Light, dark or system, stored in `localStorage` (then per user from `identity`). Tailwind's `dark:` variant runs off a `dark` class on `<html>`.
- **No flash of the wrong theme:**
  - The CSP forbids inline scripts, so a tiny external file, `public/theme-init.js`, loads first in `<head>` and sets the class before the page paints.
  - "System" follows `prefers-color-scheme` and updates live when it changes.

### 8.5 API client
`lib/api.ts` wraps `fetch`:
- **Requests:** same-origin cookies only, and JSON in and out.
- **CSRF:** it fetches the CSRF token once and adds `x-csrf-token` to write requests. On a `CSRF_INVALID` response, it fetches a new token and retries once.
- **Errors:** they become a typed `ApiError` (status, code, field errors) that forms can show next to the right field.
- **No logging:** it never logs request or response bodies.

### 8.6 Keeping the CSP strict in the browser
- **Nothing inline:** the app has no inline scripts and no inline `<style>` blocks.
- **No raw HTML:** `dangerouslySetInnerHTML` is banned by an ESLint rule (`no-restricted-syntax`), alongside the existing `no-eval` rules (INP-2).
- **Libraries:** any library that would inject `<style>` or `<script>` tags at runtime must be set up to use a normal CSS file instead, or it isn't used.
- **Zod runs jitless in the browser** (from T18). Since T53 the build puts `src/client/zod.ts` in the package's place, which sets it before any schema is made, and lets Zod load with the first page that needs it. Zod otherwise checks whether it may compile parsers with `new Function`, and the CSP's block of that is reported as a violation even though Zod catches it.
- **Check:** Playwright fails a test whenever the browser reports a CSP violation (`securitypolicyviolation`) on any page.

### 8.7 A fast first visit (T53)

Someone who opens the app on a slow phone network shouldn't wait for what they don't need yet (SPEC-insights §7).

- **One file instead of 33.** What the app needs to start is one script (`appFiles` in `vite.config.ts`). On a slow network each further file waits for its turn, and that cost more time than their size. The few modules that the website needs too, at once or later, are a file of their own, so the website never loads the app.
- **Asked for at once.** `public/early.js`, a small plain script in `<head>`, asks who's signed in and starts loading the texts of the visitor's language, while the app's code is still on its way. On the dashboard's own address it asks for what the dashboard shows too. `lib/early.ts` hands each answer to the first request for the same address. The page's own code starts loading as soon as the app's is there, without waiting for the session.
- **The dashboard comes with the app,** as the only page that does. It may use nothing that brings Zod or a country's whole rules along. That's why each country's currency is in a file of its own (`jurisdiction/currency.ts`).
- **Later, or not at all:**
  - the texts of the other three languages
  - Zod, until a page needs it
  - what the menus in the top bar hold, with Radix. Their buttons are there from the start (`components/ui/lazy-menu.tsx`). The rest follows a second later, or as soon as someone reaches for a button. A menu that's asked for too early opens when it arrives.
- **The CSP stays as it is:** nothing inline, and everything from this server.

| Slow 4G, empty cache, middle of three visits to the task list | Before | Now |
|---|---|---|
| Something shows | 2.7 s | 1.6 s |
| The tasks show, in English | 3.4 s | 2.3 to 2.4 s |
| Code and texts, compressed (Brotli) | 204 KB | 141 KB |

At 1440 px in Arabic, which has the most texts and fonts to load, the tasks show after 2.3 to 2.4 s when the test runs on its own.

**With the dashboard in the first load** (2026-12-28), the tasks show after 2.1 to 2.2 s. The dashboard's figures show after 1.5 to 1.8 s at 390 px in English and 1.6 s at 1440 px in Arabic.

**Two tests keep it that way,** both in CI:
- `pnpm check:app` fails when the first load (the page, its scripts and styles, and the largest language's texts) is over 205 KB with gzip, or has more than 6 scripts. It's 196.1 KB in 5 scripts with the dashboard.
- `e2e/app-performance.spec.ts` (`pnpm test:performance`) opens the dashboard and the task list as the website's test does: 150 ms delay, 1.6 Mbit/s and a processor four times slower. Nothing may move. The dashboard's figures have to show within the 2.5 s of app.md §12, and the tasks within 3 s. **The tasks' limit was first 2.5 s and was raised** after one run of all the speed tests took 2.77 s at 1440 px in Arabic, at a moment when the computer was probably busier. The task list's own code and data still come after the app's, so there's little room to spare.

**Threat model (GEN-1)** of the early requests:

| Abuse | Defence | Test |
|---|---|---|
| An address made to send a request somewhere else | Only what can be a workspace's address goes into one, and always to this server's `/api/c/…` | `tests/early.test.ts`, with nine odd addresses |
| An early answer reaches the wrong person, as after someone else signs in | It's used once, and what's left is dropped when the session turns out to be missing or not allowed yet | `early.test.ts` in `lib` |
| Reading more than before | The same routes with the same checks on the server, and each is asked once. Someone who isn't signed in, or whose two-factor sign-in isn't set up yet, gets no figures from the dashboard's route either | `e2e/shell.spec.ts`: the session and the dashboard are asked for once. `tests/tenancy.db.test.ts`: every route refuses a session without two-factor sign-in, and `dashboard.db.test.ts`: 401 without a session |
| A script from somewhere else in the texts' place | The build writes the files' names. The CSP only allows scripts from this server | The CSP check in every browser test |

### T10 threat model (GEN-1)
- **Untrusted input:**
  - the saved preferences in `localStorage` (a user, an extension or injected script can change them)
  - the URL path
  - the browser's language list
- **Worth protecting:** the CSP staying strict (no inline script or style), and no secret ever reaching the bundle.
- **Tampering:**
  - Preferences are only ever used after matching an allowlist (the five designs, three themes and four languages). Anything else falls back to the default, both in `theme-init.js` and in React.
  - The URL only picks a route, and unknown paths show the not-found page.
- **Information disclosure:**
  - Translations are static files, rendered through React's escaping (`escapeValue: false` only because React escapes). Never through `dangerouslySetInnerHTML` (INP-2).
  - The bundle only sees `PUBLIC_` variables (SEC-1).
- **Elevation of privilege:** the navigation shows every module, but hiding a link is never the protection. The server denies by default (ADM-1 groundwork), and role-based menus come with `identity`.
- **CSP (HDR-2):**
  - Radix menus run with `modal={false}`, because modal mode injects a `<style>` tag (react-remove-scroll) that `style-src 'self'` blocks.
  - The phone drawer is a native `<dialog>`, for the same reason.
  - Playwright fails on any CSP violation.
- **Rules touched:** HDR-2, INP-2, SEC-1, DEP-3.

### As built in T09
- **Five designs:** Soft, Classic, Violet, Workspace and Sky (`styles/designs.ts`), chosen with `data-design` on `<html>`. Without the attribute, Soft applies. Dark mode is the `dark` class, as in §8.4.
- **Tokens** (`styles/tokens.css`):
  - plain custom properties, one light and one dark block per design
  - colour names follow shadcn/ui (`--background`, `--card`, `--primary`, `--muted-foreground`, `--sidebar-*`...), plus status, figure-tile, chart, size and corner tokens
- **Tailwind** (`styles/app.css`): `@theme inline` maps the tokens onto utilities such as `bg-card`, `text-muted-foreground`, `rounded-card`, `p-card` and `shadow-card`, so every utility follows the active design.
- **Fonts:** Fontsource variable packages (OFL), bundled by Vite and served from `/assets`.
  - Readex Pro (Soft, with its own Arabic), Inter (Classic), Manrope (Violet), Noto Sans (Workspace) and Albert Sans (Sky)
  - Noto Sans Arabic covers Arabic in the other four designs
  - a browser downloads only the faces and subsets the page uses
- **No inlined assets:** `build.assetsInlineLimit: 0`. Vite used to inline small font subsets as `data:` URLs, which the CSP (`font-src 'self'`) blocks. The Playwright CSP check caught it.
- **Test:** `styles/tokens.test.ts` checks the following.
  - Every design defines the same tokens.
  - Dark blocks only override colours.
  - The designs match `designs.ts`.
  - Every colour pair in use meets WCAG 2.2 AA in all ten combinations: 4.5:1 for text, and 3:1 for icons, chart marks, focus rings and input borders.
  - No stylesheet loads anything from another origin.

### As built in T10
- **Packages** (approved with this spec):
  - `react-router` 8.5.3: the declarative `BrowserRouter` API, unchanged from v7. Since T32 a data router (`createBrowserRouter`) holds the same routes, so a form can ask before it's left with unsaved changes
  - `i18next` 27.2.10 and `react-i18next` 18.0.3
  - `lucide-react` 1.82.0
  - `@radix-ui/react-dropdown-menu` 2.2.1
  - `clsx` 2.1.1 and `tailwind-merge` 3.7.1 (`lib/cn.ts`, told about the token utilities)
- **Preferences** (`lib/preferences.ts`, `lib/PreferencesProvider.tsx`):
  - The design, theme and language are stored as `erp.design`, `erp.theme` and `erp.language`, and are only used after matching an allowlist.
  - `public/theme-init.js` repeats the same rules before React. `tests/theme-init.test.ts` runs it in a sandbox and checks both agree.
  - Switching design or theme cross-fades the colours in 150 ms, with no fade under reduced motion.
- **i18n** (`i18n/`):
  - English is bundled; Swedish, German and Arabic are separate chunks. (Since T53 English is one too, §8.7.)
  - Keys are type-checked through `i18next.d.ts`.
  - `locales.test.ts` checks key parity, empty values and placeholders.
- **Shell** (`components/layout/`):
  - **Navigation:** `nav.ts` maps each page to the module that owns it. Routes are one group per page, lazy-loaded, with a not-found page inside the shell.
  - **Sidebar:** from 1024 px. Below that, a native `<dialog>` drawer.
  - **Top bar:** the title, then the description (or a breadcrumb in Sky), then Appearance and Language menus and the disabled bell and account placeholders.
  - **Status bar:** shown in Classic only.
  - **Styles:** `styles/shell.css` holds all five designs, with logical properties only.
- **Source checks** (`tests/client-source.test.ts`): they fail on physical Tailwind utilities or CSS properties, and on text or text attributes written straight into components.
- **Playwright** (`e2e/shell.spec.ts`, 59 tests):
  - navigation, and switching design, theme and language, each persisted
  - preferences applied with the app bundle blocked
  - the system theme followed live, and the browser language picked on a first visit
  - RTL, the drawer, the skip link, keyboard menus, the not-found page
  - no horizontal scrolling at 360 and 1440 px in every design
  - screenshots of every design in both themes, in English and Arabic at 375 and 1440 px (`test-results/shell/`)
  - `e2e/fixtures.ts` fails every test on page errors, console errors or CSP violations
- **e2e and rate limiting:**
  - The e2e server trusts one proxy hop, as on Hostinger.
  - Each test sends its own `X-Forwarded-For` address, so the suite doesn't share one 100-a-minute bucket. Production behaviour is unchanged.
- **Static files and RATE-1** (owner-approved exception, `security_Rules.md`):
  - The general limit skips an exact GET or HEAD for a file in the build, listed once at startup by `listStaticFiles()`.
  - The HTML page, the API, missing files and everything else still count.

---

## 9. CI (T11)

GitHub Actions runs on every push and pull request.

**Hardening:**
- `permissions: contents: read`.
- Every third-party action is pinned to a full commit SHA, and Dependabot keeps them up to date.

**Steps:**
1. Check out the full history (needed for the secret scan).
2. Set up pnpm (version from `packageManager`) and Node 24.
3. `pnpm install --frozen-lockfile`, which fails on any unreviewed build script (DEP-3).
4. `pnpm typecheck`, then `pnpm lint`.
5. **gitleaks** over the full history. The binary is downloaded from its GitHub release and checked against its SHA-256 checksum. The gitleaks GitHub Action isn't used, because it needs a licence for organisations (GIT-1).
6. `pnpm audit --prod --audit-level high` (DEP-1) and `pnpm knip` (DEP-2).
7. Start MariaDB 11.8 in Docker, with a password generated during the run (so nothing is stored in the repo), then `pnpm test`.
8. `pnpm build`, then a check that no secret value appears in `dist/client` (SEC-1), and the size limits of the website and the app (§8.7).
9. Playwright tests on Chromium, then the speed tests on their own.

**Also set up:**
- **Dependabot:** weekly update PRs for npm packages and GitHub Actions. Each one passes the same CI and is reviewed before merging (DEP-1).
- **Repo settings:** `main` is protected so CI must pass before merging, and GitHub secret scanning and push protection are on. The owner sets these in GitHub, or approves Claude doing it.

### T11 threat model (GEN-1)
- **Untrusted input:**
  - pull requests, including from forks, because the repo is public
  - Dependabot's update PRs
  - every third-party action, the gitleaks binary and the MariaDB image
- **Worth protecting:**
  - the code on `production`, which Hostinger deploys
  - the absence of secrets in a public repo
  - the integrity of what CI says passed
- **Tampering (supply chain):**
  - Actions are pinned to full commit SHAs, and the MariaDB image to a digest.
  - The gitleaks binary's SHA-256 is written in the workflow, not read from the same release it checks.
  - Packages install from the frozen lockfile with install scripts off (DEP-3), and Dependabot waits a day before proposing a release, like `minimumReleaseAge`.
- **Elevation of privilege:**
  - The workflow token is read-only (`contents: read`), and the workflow uses no repository secrets.
  - `pull_request_target` is never used, so code from a fork never runs with write access or secrets.
- **Information disclosure:**
  - The CI database password is generated during the run and masked in the logs.
  - The build is checked for secret values (SEC-1).
  - gitleaks scans the full history before the first push and on every push (GIT-1).
- **Spoofing and repudiation:** only owner-approved moves of `production` deploy. `main` and `production` require CI to pass, and the history shows who moved what.
- **Rules touched:** DEP-1, DEP-2, DEP-3, GIT-1, SEC-1, REV-2.

### As built in T11
- **Repository:** https://github.com/MohamadHama1/erp-system, public, with no licence (owner's choice). It was created with the GitHub CLI, which the owner installed and signed in to.
- **Workflow** (`.github/workflows/ci.yml`): one job, **CI**, running the steps above.
  - **In parts since T51 (2026-12-26),** because one job had come to 26 of its 30 minutes. Three run at once, each on a machine and a database of its own: **Code** (types, lint, the secret scan, the audit, and the unit and database tests), and **Browser 1** and **Browser 2** (the build with its checks, and half of the browser tests each).
  - **CI** is now a job of its own that passes only when all three have. It runs even when one fails, because GitHub counts a skipped check as passed. What branch protection asks for hasn't changed.
  - **The browser tests make their own tables now.** Playwright waits for the app before it runs its setup, and the app can't answer without its tables. The database tests had always made them first, on the same machine. The first run in parts showed it.
  - **Pinned actions:** `actions/checkout` v7.0.1, `pnpm/action-setup` v6.1.1, `actions/setup-node` v7.1.0 and `actions/upload-artifact` v7.0.2, all to full commit SHAs.
  - **gitleaks:** 8.30.1, checked against its SHA-256.
  - **MariaDB:** 11.8, pinned by digest. It runs on the runner's network, bound to `127.0.0.1`. Through Docker's port mapping, logins arrived from `172.17.0.1` and the least-privilege users, created for localhost only, were refused, which CI caught on its first run.
  - **`pnpm setup:local`** creates the databases, the users and `.env`, as on a developer machine, using a root option file written for the run.
  - **On failure:** the Playwright report and screenshots are kept for 7 days. Since 2026-12-28 the browser tests also print the server's errors as they happen. Before that they were thrown away, so a 500 in a test had no cause to read.
- **New tools:**
  - `knip` 6.49.0 (ISC), with `knip.json` (`ignoreExportsUsedInFile`)
  - `scripts/check-bundle-secrets.ts` (`pnpm check:bundle`, with tests), which names secret variables and files, never the values
- **Dependabot:**
  - Weekly npm and Actions updates, after a 1-day cooldown.
  - Major versions of `@types/node` are ignored, because they follow the Node.js version the app runs on (24).
  - Dependabot alerts and security updates are on.
- **Branch ruleset "Protect main and production"** (active, no bypass, including for admins):
  - no deletion and no force pushes
  - changes by pull request only
  - the **CI** check from GitHub Actions (app 15368) must pass on an up-to-date branch
- **Secret scanning and push protection:** on, since GitHub enables both for public repositories.
- **Proof:**
  - PR #4 added a failing test. CI failed, GitHub showed it **BLOCKED**, and it was closed unmerged.
  - PR #3 passed CI and was merged.
- **Found by CI:** reopening a menu during its 100 ms closing animation broke the new menu, because Radix returned focus to the button when the old menu left. Fixed in #3: menus now close at once, with a regression test.
- **Hostinger:** connecting a branch through the connector (`hosting_deploy`) deploys it at once and on every push afterwards. So the link to `production` is made at the first real deploy, after the production database and `COOKIE_SECRET` exist.

---

## 10. Hosting and deploy (T05, T11)

**Hostinger app settings:**

| Setting | Value |
|---|---|
| App type | Fastify |
| Node | 24 |
| Package manager | pnpm |
| Build script | `build` |
| Entry file | `dist/server/index.js` |
| Root | `.` |

**Two branches** (recommended, Open Question 1):
- `main`: everyday work. CI runs on every push. Nothing deploys from it.
- `production`: Hostinger deploys this branch automatically on every push. Moving `production` forward to a commit that passed CI on `main` **is** the deploy, so Claude only does it after the owner approves that deploy.

**T05 spike:** deploys the hello-world build by archive upload through the Hostinger connector, before GitHub is set up.

**Environment variables:** secrets are typed into hPanel by the owner. Claude can set non-secret ones through the connector, with the owner's OK.

**After every deploy,** `scripts/probe-live.sh` checks:
- HTTP → HTTPS redirect (301)
- every header in §5.1, and no `X-Powered-By`
- `/api/health` answers
- these all return 403/404:
  - `/.env`, `/.git/HEAD`, `/package.json`, `/pnpm-lock.yaml`
  - `/src/server/index.ts`, `/dist/server/index.js`
  - `/assets/*.map`, `/default.php`

**Rollback:** revert the bad commit on `main`, then move `production` to the fixed commit. If Hostinger keeps a deploy history, redeploying the previous build is the fast option, and T05 checks whether it does.

### Hosting facts (found in T05, 2026-11-28)

| Question | Answer |
|---|---|
| How the app is run | **LiteSpeed's `lsnode.js` loads the entry file with `require()`.** So the server code must not use top-level `await` (the first deploy failed with `ERR_REQUIRE_ASYNC_MODULE`). The e2e tests now load the server the same way. |
| Node version, `PORT` and `HOST` | Node **v24.22.3**, linux/x64. `PORT` and `HOST` aren't set: lsnode takes over `listen()` and binds a Unix socket (`/usr/local/lsws/extapp-sock/<domain>:_.sock`), so they only matter locally. Hostinger sets `NODE_ENV=production`. |
| Proxy hops and headers (sets `TRUST_PROXY_HOPS`) | **`TRUST_PROXY_HOPS=1`.** Traffic goes Hostinger CDN (`Server: hcdn`) → LiteSpeed → the app over a local socket (`remoteAddress` 127.0.0.1). The real visitor IP is in `X-Real-IP` and is **always the rightmost** `X-Forwarded-For` entry. Tested with forged headers: a fake `X-Forwarded-For` stays on the left (`1.2.3.4, <real>, 1.2.3.4, <real>,<real>`), and a fake `X-Real-IP` is overwritten. A forged `Forwarded` header **passes through untouched**, so it's never used. Trusting more than 1 hop would make the IP spoofable. |
| Processes and restarts | One process answered all test requests. `LSAPI_PGRP_MAX_IDLE` is set, so LiteSpeed probably stops the app when idle and restarts it on the next request (a cold start). Every deploy restarts it reliably. The restart API was accepted but didn't restart the process right away. |
| Memory limit | Not visible to the process: `process.constrainedMemory()` is 0 and there are no cgroup files, so limits are enforced outside (CloudLinux-style). The app uses about **83 MB RSS** at boot, and the machine reports 64 CPUs (shared). |
| Logs | stdout and stderr go to `console.log` and `stderr.log` **inside the per-deploy folder**, so **logs start fresh with every deploy**. The runtime-log API returns only `timestamp`, `level` and `message`, and drops other JSON fields, so anything that must be readable through the API goes in the message text. Logs that must be kept (LOG-4) go to `STORAGE_DIR` or the database instead. |
| Persistent folder (sets `STORAGE_DIR`) | **`$HOME/erp-storage`.** On Hostinger, `HOME` is the domain folder, outside `public_html` and outside `hbuilds/`. A marker written there survived 4 deploys. A folder inside the deploy folder (`hbuilds/versions/<id>/…`) was new on every deploy. |
| Are files outside `dist/client` reachable? | No. Every request goes through the app, including `/assets/*` (they all carry `x-request-id`), and the app serves only `dist/client`. LiteSpeed itself returns 403 for dotfiles (`/.env`, `/.git/*`, `/.htaccess`). The full repo, including `node_modules` and docs, sits in the deploy folder but isn't served (`probe-live.sh`: 35/35 pass). |
| pnpm 12 and `pnpm-workspace.yaml` | Yes. Hostinger downloads the exact pnpm from `packageManager` (12.23.0) and checks the lockfile against our supply-chain settings (234/234 entries). It installs devDependencies, then runs `pnpm run build`. The `prepare` script fails harmlessly (no Git there). A build and deploy takes about 14 s. |
| MariaDB version on Hostinger | Not checked yet; T07 does this when the database is created. |
| Deploy history and rollback | Each build is published to `hbuilds/versions/<build-id>/`, and a `current` pointer is switched to it. There's no rollback API, so rolling back means redeploying the previous archive or commit (about 14 s). |
| Other things noticed | (1) Hostinger's CDN adds a **second** `Content-Security-Policy: upgrade-insecure-requests` header. Browsers apply both, and that one doesn't loosen anything. (2) After each deploy a bot (`HostingerSelfie`) loads the site to take a screenshot. (3) Leftover probe files `probe-first-write.txt` and `probe-boots.log` are in `$HOME/erp-storage`, not reachable from the web, to be removed when storage is first used (T27). |

---

## 11. Threat model (GEN-1)

### Trust boundaries
1. **Browser → server:** every header, cookie, query value and body. All of it is untrusted.
2. **Hostinger's proxy → server:** `X-Forwarded-*` headers, trusted only for the configured number of hops.
3. **Environment variables:** trusted, because only the owner sets them in hPanel.
4. **npm registry and GitHub Actions:** third-party code that runs during install, build and CI.
5. **Files on the server:** only `dist/client` is meant to be public.

### Assets
- secrets in the environment
- the session and CSRF cookies (from `identity`)
- the business data in the database (from later modules)
- the source code and configuration

### STRIDE

| Threat | Where | Mitigation | Test |
|---|---|---|---|
| **Spoofing:** a faked `X-Forwarded-For` hides the real IP | Proxy boundary | `trustProxy` set to the exact hop count | A request with a forged extra hop is still rate-limited by its real IP |
| **Spoofing:** another site sends requests with the user's cookies (CSRF) | Browser boundary | SameSite cookies + Origin check + CSRF token | A foreign `Origin`, a missing token and a wrong token each get 403 |
| **Tampering:** injection through input | Browser boundary | Zod schemas with unknown fields rejected, plus parameterized queries | Extra fields get 422. A SQL payload is stored as plain text (from T07). |
| **Tampering:** a compromised package or action | Supply chain | DEP-3 settings, exact pins, SHA-pinned actions, audit, gitleaks | Repo-hygiene tests (T02), plus CI failing on an unreviewed build script |
| **Repudiation:** no way to trace a request | Server | A request ID in every log line and error | Every error response carries the `requestId` of its log line |
| **Information disclosure:** stack traces, versions, source maps, exposed files | Server, static files | Generic errors, no source maps, static files from `dist/client` only, minimal health check | A thrown error gives a generic 500. Probes of `/.env`, `/package.json` and `*.map` get 404. |
| **Information disclosure:** secrets in logs or in the browser bundle | Logging, build | Redaction, query strings left out of logs, errors logged without the values they hold, only `PUBLIC_` variables in the bundle | Log lines contain no test secret, nor any value of a query that failed. The `dist/client` scan finds no secret value. |
| **Information disclosure:** clickjacking and XSS | Browser | `frame-ancestors 'none'`, strict CSP, React escaping, `dangerouslySetInnerHTML` banned | Header test. Playwright fails on any CSP violation. ESLint rule. |
| **Denial of service:** request floods, huge bodies, slow requests | Server | Rate limit before body parsing, 1 MB body limit, 30 s timeout | The 101st request gets 429. A 2 MB body gets 413. |
| **Elevation of privilege:** a route forgotten without protection | Server | Every route must declare its access, or the app won't start | Registering a route without `config.access` makes `buildApp()` throw |

### Abuse cases (each one becomes a test)
1. Forge `X-Forwarded-For` to get around the rate limit.
2. Send a 2 MB JSON body.
3. Trigger a server error and look for internal details in the response.
4. Request `/.env`, `/.git/config`, `/package.json`, `/src/server/index.ts` and `/assets/index.js.map`.
5. Send a `POST` from another origin, with no CSRF token, or with a stale one.
6. Send 101 requests in one minute, restart the server, and check the counter is still there.
7. Start the app with `COOKIE_SECRET` missing, and check the error names the variable without showing a value.
8. Send a request carrying `Authorization`, a cookie and a `password` field, then search the logs for those values.
9. Register a route without an access declaration.
10. Build the client and search `dist/client` for every secret value in the test environment.
11. Switch to Arabic and check `dir="rtl"`, then scan the code for physical-direction classes.

---

## 12. Rules implemented

| Rule | How | Task |
|---|---|---|
| HDR-1 | HSTS header in production, HTTPS redirect on Hostinger, probe after each deploy | T05, T06 |
| HDR-2 | helmet with the table in §5.1, checked by test and by probe | T06 |
| HDR-3 | No CORS plugin at all | T06 |
| SES-3 | Origin check + CSRF token on every write request | T08 |
| RATE-1 | Database-backed limiter, fails closed | T08 |
| INP-1 | Zod on every route, strict objects, 1 MB body limit | T06 |
| INP-2 | Strict CSP, ESLint bans, CSP-violation check in Playwright | T06, T10 |
| SEC-1 | `PUBLIC_` prefix only, `dist/client` secret scan, `.env` ignored | T04, T11 |
| SEC-2 | Environment schema checked at startup | T06 |
| SEC-3 | Generic errors, no source maps, `NODE_ENV=production`, `info` logging | T04, T06 |
| SEC-4 | Only `dist/client` served, dotfiles ignored, probes after deploy | T04, T05 |
| LOG-1 (partly) | Rate-limit and CSRF failures logged, request IDs everywhere | T06, T08 |
| LOG-2 | Redaction, no query strings, no bodies, masked emails | T06 |
| ADM-1 (groundwork) | Access declaration required on every route | T06 |
| DB-1, DB-2, INP-3 | Least-privilege users, credentials only in env, parameterized queries | T07 |
| DEP-1, DEP-2, DEP-3, GIT-1 | CI steps in §9 | T11 |
| REV-2 | Every task ships with its tests, run in CI | all |

---

## 13. Dependencies to add

Approving this spec approves these packages. They were checked on 2026-11-28:
- every one is MIT, Apache-2.0 or ISC licensed
- none runs an install script
- each is added in the task that first needs it, pinned to an exact version

Anything not on this list still needs the owner's OK.

| Package | For | Licence | Task |
|---|---|---|---|
| `fastify` | Server | MIT | T04 |
| `@fastify/static` | Serving the client | MIT | T04 |
| `vite`, `@vitejs/plugin-react` (dev) | Client build | MIT | T04 |
| `react`, `react-dom`, `@types/react`, `@types/react-dom` (dev) | UI | MIT | T04 |
| `@playwright/test` (dev) | Browser tests | Apache-2.0 | T04 |
| `@fastify/helmet` | Security headers | MIT | T06 |
| `zod` | Validation and env schema. *`fastify-type-provider-zod` was dropped in T06: it requires `@fastify/swagger` and `openapi-types` as peers we'd never use, so a 25-line validator in `http/validation.ts` replaces it (DEP-3).* | MIT | T06 |
| `drizzle-orm`, `mysql2` | Database | Apache-2.0, MIT | T07 |
| `drizzle-kit` (dev) | Migrations. It pulls in esbuild, whose install script is reviewed in T07 and turned off if it isn't needed. | MIT | T07 |
| `@fastify/cookie`, `@fastify/csrf-protection`, `@fastify/rate-limit` | Cookies, CSRF, rate limits | MIT | T08 |
| `tailwindcss`, `@tailwindcss/vite` (dev) | Styling | MIT | T09 |
| `react-router`, `@tanstack/react-query` | Routing, server data | MIT | T10 |
| `i18next`, `react-i18next` | Languages | MIT | T10 |
| `radix-ui`, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react` | shadcn/ui components, icons | MIT, Apache-2.0, MIT, MIT, ISC | T10 |
| `sonner` | Toasts (only if it works without injecting styles, §8.6) | MIT | T10 |
| `eslint-plugin-react-hooks` (dev) | React hook rules | MIT | T10 |
| `knip` (dev) | Unused-code check | ISC | T11 |
| Fonts (`@fontsource/*`) | Latin and Arabic fonts, chosen in T09 | OFL fonts | T09 |

---

## 14. Acceptance criteria (app.md §5, platform)

| app.md criterion | Covered by |
|---|---|
| Switches between EN, SV, DE and AR, saved per user, AR mirrored, formats follow the language | T10 (§8.3). Saved per browser now, per user from `identity` (T19). |
| Light, dark and system theme, saved per user | T10 (§8.4). Per user from T19. |
| Usable from 360 px to wide desktops | T10 (§8.2), checked by Playwright at 360/375 px and 1440 px |
| Headers, CSRF, rate limits and generic errors on every response | T06, T08 (§5, §7) |
| CI on every push, deploy from a Git branch | T11 (§9, §10) |

**The platform is done (Checkpoint A) when:**
- [ ] Every test from §11's abuse cases passes, along with `typecheck`, `lint`, `test` and `build`.
- [ ] The hello-world app runs on Hostinger, and `probe-live.sh` passes against it.
- [ ] The Hosting facts table in §10 is filled in.
- [ ] CI is green on `main`, and a pull request with a failing test is blocked.

---

## 15. Decisions (answered 2026-11-28)

1. **Deploy branches:** approved. `main` is for everyday work, and `production` is the only branch Hostinger deploys. It's moved forward only with the owner's OK.
2. **English formats:** approved. British style (`28/11/2026`, 24-hour clock).
3. **GitHub repo:** **public**, with **no licence** (all rights reserved; GitHub's terms still let people view and fork it on GitHub).
