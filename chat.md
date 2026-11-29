# Chat log: requests and decisions

This file records what the owner asked for and what was decided, so any session can pick up where the last one left off.

- **New entries:** add one whenever the owner makes or changes a decision, and put it at the bottom.
- **Size:** keep entries short and link to the file holding the detail.
- **What not to log:** secrets and account passwords.

---

## 2026-11-28

### Skills and tools
- **Skills the owner wants used:**
  - Emil Kowalski's skills
  - Addy Osmani's agent-skills
  - Impeccable
  - scroll-craft
  - Humanizer
- **Browser testing:** Playwright MCP. All of these are installed and visible.
- **Dropped:** open-seo is not used.

### Hosting
- **Host:** Hostinger, through the Hostinger connector, which works.
- **Target:** the new plan bought 2026-11-28, website `upright-darksalmon-hummingbird-32.hostingersite.com`. The owner confirmed this target.
- **Leave alone:** the older plan with the owner's other sites.
- **Free domains:** the plan has unclaimed free domain options. Nothing is claimed yet, and claiming needs the owner's OK.
- **Deploys:** every deploy overwrites the site, so the owner confirms each one.

### Compliance
- **Asked for:** SOC 2, HIPAA, GDPR and ISO 27001 compliance.
- **Explained:**
  - GDPR can largely be met in the build.
  - SOC 2 and ISO 27001 need the company's own audit. The app supplies the technical controls.
  - HIPAA: Hostinger signs no BAA, so **no health records (PHI) on Hostinger**.
- **Hostinger:**
  - has a GDPR DPA
  - says it holds ISO 27001:2022
  - no SOC 2 report was found

### Project type
- **Not a static site.** It's a full web app with a backend and a database.

### Security rules
- **Rules file:** [security_Rules.md](security_Rules.md) holds 45 rules, each with a "Done when" test and a compliance mapping.
- **Binding:** the owner said to follow them throughout development. [CLAUDE.md](CLAUDE.md) makes them binding for every session.
- **Testing is on hold** until the owner says to start. That covers the security test pass and the Report. Whether it also covers tests written alongside each feature is Open Question 5 in [app.md](app.md).
- **Live placeholder site:** a read-only look found HTTPS working, but the security headers were missing and the server revealed its PHP version. These get fixed in the first deploy.

### App description and plan
- **Feature list:** the owner gave the full list, ordered ⭐ MVP, ➕ phase 2, 🚀 advanced, across 12 areas: core, tasks, CRM, sales and invoicing, finance, booking, HR, inventory, communication, documents, reports, compliance.
- **Workflow:** the owner asked for Addy Osmani's agent-skills to plan and develop it.
- **Spec:** [app.md](app.md) is written as a draft and waits for the owner's approval. It contains:
  - a capability map of 12 modules with a build order
  - V1 acceptance criteria per module
  - a proposed stack: TypeScript, Fastify, React + Vite, MySQL with Drizzle, Better Auth, Hostinger Node.js
- **Moved into V1 because of the security rules:**
  - two-factor authentication
  - the security log
- **Recommended, not yet decided:** lock issued invoices and correct them with cancellation invoices (GoBD).
- **Project files the owner asked for:** CLAUDE.md, chat.md, security_Rules.md, app.md.

### Waiting on the owner
The 7 open questions in app.md §16:
- single business or SaaS
- app name
- invoice lock
- stack
- testing scope
- permission matrix
- federal state

### Spec approved, with the owner's answers
- **Name:** ERP System.
- **Purpose:** a personal portfolio project for the owner's CV. One company per installation, with tables ready for more. Fictional demo data only.
- **Invoices:** issued invoices are locked in V1 and corrected with cancellation invoices.
- **Stack:** approved. **Everything must be free and open source, with no paid tools.** The only cost is the Hostinger plan the owner already has.
- **Testing:** tests are written alongside every feature, and the security rules are followed throughout. Full security test passes run when Claude judges it's time; the schedule is in [app.md §10](app.md#10-testing-strategy).
- **Process:** read the project `.md` files before every step. This is now in [CLAUDE.md](CLAUDE.md).
- **Permissions:** the permission matrix is approved as written.
- **Country:** the owner is in Helsingborg, Sweden. The app supports **Sweden and Germany, switchable per company**. Asked about this because the original feature list was built on German rules. The country rules live in a new `jurisdiction` module.
- **Languages:** English, Swedish, Arabic (RTL) and German.
- **Next:** the task plan (`tasks/plan.md`, `tasks/todo.md`), then `spec/SPEC-platform.md`.

### Task plan written, waiting for approval
- [tasks/plan.md](tasks/plan.md) and [tasks/todo.md](tasks/todo.md) cover 59 tasks in 10 phases, with checkpoints and the four security passes.
- **Early hosting check:** T05 deploys a hello-world page to Hostinger to find out whether uploads survive a redeploy and whether source files are exposed. It needs the owner's OK, because it replaces the placeholder site.
- **Open questions for T11:**
  - a public or private GitHub repo
  - the repo licence

### Plan approved, T01 done
- **Approval:** the owner approved the plan and T01 ("Approve, start T01").
- **Tools installed** with winget from the official publishers:

| Tool | Version | Licence | Source |
|---|---|---|---|
| fnm | 1.39.0 | GPL-3.0 | github.com/Schniz/fnm |
| Node.js (through fnm) | 24.22.3 | MIT | nodejs.org. Node 26.13.1 is still the default on PATH. |
| pnpm | 12.23.0 | MIT | github.com/pnpm/pnpm |
| MariaDB Server | 11.8.2 (LTS) | GPL-2.0 | mariadb.org |
| gitleaks | 8.30.1 | MIT | github.com/gitleaks/gitleaks |
| Mailpit | 1.34.0 | MIT | github.com/axllent/mailpit |

- **Version changes from the plan:**
  - **pnpm:** 12 is the current release, so it replaces 10.
  - **MariaDB:** 11.8 LTS was chosen over the newest (13.1) to stay closer to typical hosting.
- **MariaDB setup:**
  - runs as the `MariaDB` Windows service (automatic start)
  - listens on `127.0.0.1:3306` only
  - buffer pool cut to 512 MB, down from 4 GB
- **Root access:**
  - root has a random 32-character password, saved in `%USERPROFILE%\.erp-dev\root.cnf` (outside OneDrive and the repo, readable by this user only)
  - passwordless root login is refused
  - the `root@<hostname>` account was removed
  - the app's own database users come in T07 (DB-1)
- **Using Node 24:** run `fnm exec --using=24 <command>`, or add `fnm env --use-on-cd | Out-String | Invoke-Expression` to your PowerShell profile so `.node-version` switches automatically.
- **Next:** T02 (repository and quality tooling).

### T02 done: repository and quality tooling
- **Git repo** created on branch `main`. Nothing is committed yet; the first commit waits for the owner.
- **Supply chain (DEP-3)**, set in `pnpm-workspace.yaml`. pnpm 12 reads its settings there, not from `package.json`, and `allowBuilds` replaces `onlyBuiltDependencies`.
  - Dependency build scripts are blocked, and the install fails on any unreviewed one (`strictDepBuilds`).
  - Exact versions only.
  - Node 24 is enforced (`engineStrict`).
  - Package versions younger than 24 hours aren't installed (`minimumReleaseAge`).
- **Dev dependencies**, all from their official repos, with tens of millions of downloads a week and no install scripts:

| Package | Version | Licence |
|---|---|---|
| typescript | 6.0.3 | Apache-2.0 |
| eslint | 10.16.0 | MIT |
| @eslint/js | 10.0.1 | MIT |
| typescript-eslint | 8.74.0 | MIT |
| prettier | 3.10.1 | MIT |
| vitest | 5.1.2 | MIT |
| @types/node | 24.19.4 | MIT |

- **Version choices:**
  - **TypeScript:** 6.0.3, not 7.x, because typescript-eslint only supports TypeScript below 6.1.
  - **@types/node:** 24 to match the Node 24 runtime, not 26.
- **Secret hook:** a gitleaks pre-commit hook in `.githooks/`, switched on by `pnpm install`.
  - Tested in a throwaway repo: a commit with a fake AWS key was blocked, and a clean commit went through.
  - If gitleaks is missing, the hook blocks the commit.
- **Repo hygiene tests:** `tests/repo-hygiene.test.ts` has 20 tests. They fail if any of these get weakened:
  - the `.gitignore` secret rules
  - the `.env.example` placeholders
  - the hook
  - the pnpm supply-chain settings
  - the exact version pins
- **Verified:**
  - `pnpm typecheck`, `pnpm lint` (ESLint and Prettier) and `pnpm test` (20/20) all pass
  - gitleaks found no secrets in the 21 files that would be committed
- **Note:** the project sits inside OneDrive, so any local `.env` file gets synced to the OneDrive cloud. That matters from T07, when the `.env` gets database passwords.

### T03: platform spec written, waiting for approval
- **Spec:** [spec/SPEC-platform.md](spec/SPEC-platform.md) covers:
  - the server pipeline (12 steps in a fixed order)
  - security headers, errors, configuration and logging
  - the database layer, rate limiting and CSRF
  - the client shell, languages and right-to-left
  - themes, CI and deploy
  - a threat model with 11 abuse cases, each of which becomes a test
- **Design choices worth knowing:**
  - **Tighter than HDR-2:** the CSP has no inline-script nonce at all.
  - **Deny by default:** every route must declare who may call it, or the app refuses to start.
  - **Client IP:** the trusted proxy hop count is set exactly, never "trust all", so nobody can fake their IP to dodge rate limits.
  - **Logs:** they leave out URL query strings, because reset and invite tokens travel in URLs.
  - **Rate limits:** if the database is down, requests are refused, not let through.
  - **TypeScript:** Node 24 runs it directly in development (tested), so there's no extra build tool.
- **Dependencies:** 30 packages are listed for approval with their licences. All are MIT, Apache-2.0 or ISC, and none runs an install script.
- **Open questions for the owner:**
  - use `main` for everyday work and `production` as the only deploy branch?
  - British-style formats for the English interface?
  - (still open) a public or private repo, and its licence

### Platform spec approved, T04 started
- **Spec:** the owner approved SPEC-platform.md, including the `main`/`production` deploy branches and British formats for English.
- **GitHub repo:** **public**, with **no licence** (all rights reserved).
- **Spec change during T04:** imports use plain relative paths (`../x.ts`) instead of `#server/*` aliases, which would need custom resolve settings in Node, TypeScript and Vite. The SPA fallback only answers for paths without a dot, so `/.env` can never get a 200.

### T04 done: hello-world slice
- **What it does:** a React page served by Fastify, which calls `/api/health` and shows "ok". One Node process serves the page, its assets and the API.
- **Packages added** (approved with the spec, exact versions, all MIT except Playwright, which is Apache-2.0):

| Package | Version |
|---|---|
| fastify | 5.12.8 |
| @fastify/static | 11.0.0 |
| react, react-dom | 19.3.1 |
| vite | 8.4.0 |
| @vitejs/plugin-react | 6.3.0 |
| @types/react | 19.3.3 |
| @types/react-dom | 19.3.0 |
| @playwright/test | 1.65.1 |

- **`pnpm dev`:** `scripts/dev.ts` runs Vite (:5173, which proxies `/api`) and the server (:3000, with `node --watch`). It uses Node's own TypeScript support, with no extra tools.
- **Build:** `pnpm build` = `vite build` (to `dist/client`, without source maps), then `tsc -p tsconfig.server.json` (to `dist/server`, using NodeNext resolution).
- **Tests and checks:**
  - **API tests:** 29, using `app.inject`:
    - the health check
    - a fresh request ID, ignoring any sent by the client
    - generic JSON 404s
    - the SPA fallback
    - `/.env`, `/%2Eenv`, `/package.json`, `/src/...` and `*.map` all 404
    - directories don't list their files
    - a crash gives a generic 500, without the password or path it contained
  - **Playwright:** 2 smoke tests in Microsoft Edge (already on Windows, so no browser download; CI will use Chromium).
  - **All checks:** `pnpm typecheck`, `pnpm lint` and `pnpm test` (49/49 including the repo-hygiene tests) all pass.
  - **Manual checks:**
    - `pnpm start` answered correctly over real HTTP, and every probe of a sensitive file got a 404
    - `pnpm dev` served the page and the proxied API, and restarted the server when `app.ts` changed
  - **Secret scan:** gitleaks found nothing in the 36 files that would be committed.
- **Fixed along the way:**
  - In `@fastify/static` 11, `setHeaders` gets a Fastify reply, not the raw response.
  - `/` needs its own route, because directory indexes are off.
- **Not committed yet:** still waiting for the owner to ask for the first commit.

### T05 started: owner approved the hosting-spike deploy
- **Conflict found:** CLAUDE.md says "never deploy while a Critical rule fails", but the hello-world build had no security headers and no rate limiting (planned for T06 and T08).
- **Owner's decision:** add the security headers (HDR-1, HDR-2) before deploying, and record **RATE-1 as an exception until T08**, because the limiter needs the database. It's in the security_Rules.md Exceptions table.
- **How the facts get read:** the Hostinger connector can read the app's runtime logs. The spike logs what it finds at startup, so no temporary public endpoint is needed.

### T05 done: the hello-world app is live on Hostinger
- **Deploys:** 6 archive builds in total, all part of the approved spike. The last one is the clean app without the probe. `scripts/probe-live.sh` passed **35/35**: HTTPS redirect, every security header, no `X-Powered-By`, no CORS, and every sensitive file returning 403/404.
- **Problems found and fixed:**
  - **The first deploy answered 503.** Hostinger starts the app through LiteSpeed's `lsnode.js`, which loads it with `require()`, so top-level `await` breaks it. `index.ts` now uses `main()`, and the Playwright tests load the server with `require()` too, so this can't come back unnoticed.
  - **Log fields:** Hostinger's log API only shows `timestamp`, `level` and `message`. The logger now writes those fields, with text levels.
  - **Favicon 404:** the browser's automatic `/favicon.ico` request made a smoke test fail at random, so a small SVG favicon was added. The T09 design replaces it.
  - **Impeccable cache:** the plugin writes `.impeccable/hook.cache.json` into the project, so that folder is now in `.gitignore` and `.prettierignore`.
- **Hosting facts:** the full table is in [SPEC-platform §10](spec/SPEC-platform.md). Highlights:
  - **Storage:** `STORAGE_DIR = $HOME/erp-storage` (the domain folder) survives redeploys. The deploy folder itself is replaced every time.
  - **Visitor IP:** `TRUST_PROXY_HOPS = 1`. The real visitor IP is always the rightmost `X-Forwarded-For` entry. Forged headers were tested, and trusting more hops would make the IP spoofable. The `Forwarded` header passes through untouched, so it's never used.
  - **Logs:** they reset with every deploy, so logs that must be kept go to storage or the database.
  - **pnpm:** Hostinger uses exactly pnpm 12.23.0 and honours our supply-chain settings. A deploy takes about 14 s.
  - **No rollback API:** rolling back means redeploying the previous version.
  - **CDN:** Hostinger's CDN adds a second, harmless CSP header (`upgrade-insecure-requests`).
- **Probe removed:** `src/server/hosting-probe.ts` is deleted. It logged visitor IPs, which shouldn't stay. Its leftover marker files in `$HOME/erp-storage` aren't web-reachable and get removed in T27.
- **Still open:** RATE-1 is an exception until T08. Nothing is committed yet.

### First commits
- **The owner asked for a commit,** so there are two on `main`:
  - `5cdcc15`: docs and plans
  - `c1591b7`: platform tooling and the hello-world app
- **Checks:** the gitleaks hook scanned both and found nothing. The Git email is a GitHub noreply address, so the personal email stays out of the public repo.
- **Not pushed:** there's no remote yet. That comes in T11.

### T06 done: security baseline middleware
- **Startup checks (SEC-2):** `config/env.ts` validates the environment.
  - `NODE_ENV` is always required.
  - In production, `APP_ORIGIN` (https, except loopback), `TRUST_PROXY_HOPS` and `STORAGE_DIR` are required with no defaults, and `LOG_LEVEL` must be `info` or quieter.
  - Errors name the variables and never print values. A test starts the real entry file to prove it.
- **Deny by default (ADM-1 groundwork):** a route without `config.access` stops the app from starting, and any non-public route answers 401 until identity exists. The 401 still carries the security headers.
- **Validation (INP-1):** Zod schemas for every route, with 422 and field codes only. A test caught the first version echoing unknown field names, which are attacker input; fixed.
- **Client IP:** `trustProxy` trusts exactly `TRUST_PROXY_HOPS` hops. A test replays the forged header Hostinger delivered in T05.
- **Limits:** 1 MB bodies (413 above that), a 30 s request timeout, and no CORS headers even on preflight (HDR-3).
- **Logging (LOG-2):**
  - redaction of passwords, tokens, cookies and auth headers, up to two levels deep
  - one line per request, without the query string
  - `maskEmail()`
- **Static files:** served through our own route (`serve: false`). App routes skip the filesystem, and a test checks that path traversal is refused. This also fixed a burst of response listeners on every SPA page load, found from a `MaxListenersExceededWarning`.
- **Dependency choices:**
  - **Dropped `fastify-type-provider-zod`:** it pulled in `@fastify/swagger` and `openapi-types` as required peers. 25 lines of our own replace it, and `zod` is the only new runtime dependency.
  - **Replaced the deprecated `disableRequestLogging`** with `logController`.
- **Verified:**
  - typecheck and lint pass
  - **113 tests** and 2 Playwright tests pass, with zero warnings
  - `pnpm dev` works, and `pnpm start` without a `.env` refuses with "missing NODE_ENV"
  - `pnpm audit`: no known vulnerabilities
- **Before the next deploy:** set `APP_ORIGIN`, `TRUST_PROXY_HOPS=1` and `STORAGE_DIR` on Hostinger, with the owner's OK (noted under T11). Not committed yet.

### T06 committed, T07 done: database layer
- **T06 commit:** `5490fd0`. The gitleaks hook **blocked the first try**, flagging two test sentinels named `secret` as possible API keys. They were renamed to `sentinel`, with no allowlist or ignore comment needed, and the commit then passed.
- **New packages** (approved with the spec):
  - `drizzle-orm` 0.45.4 (Apache-2.0)
  - `mysql2` 3.24.6 (MIT)
  - `drizzle-kit` 0.31.11 (MIT, development only)
- **esbuild review (DEP-3):** `strictDepBuilds` stopped the install on three esbuild versions (all from drizzle-kit) with a postinstall script. I reviewed the script: it only checks the platform binary, or downloads it if that's missing. The binary package is installed anyway, so it's recorded as `esbuild: false` in `pnpm-workspace.yaml`, and drizzle-kit works without it.
- **Local databases:** `pnpm db:setup` created `erp_dev` and `erp_test` with two users.
  - `erp_app` has SELECT, INSERT, UPDATE and DELETE only.
  - `erp_migrate` also has schema rights.
  - Both have 40-character passwords, only in the gitignored `.env` and never printed. `DB_PASSWORD` must be at least 32 characters (DB-2), and the app never receives the migration login.
- **Migrations:** the first one is `0000_platform_rate_limits`, the system table T08 needs. `pnpm db:migrate` is safe to run again, and `pnpm db:seed` runs; modules add demo data later.
- **INP-3:** an ESLint rule blocks `sql.raw()` and SQL built with `${}` or `+`, and a test proves the rule fires. It immediately caught `db-setup.ts` building a GRANT with `${}`, which now uses fixed strings.
- **Tests (18 against real MariaDB):**
  - `erp_app` can't DROP, TRUNCATE, CREATE, ALTER, CREATE INDEX, GRANT or CREATE USER, or read other databases.
  - Injection payloads are stored as plain text, and multiple statements per query are refused.
  - Times are stored in UTC.
  - Health answers 503 with no details when the database is down.
  - The run leaves no data behind (0 rows after).
- **Hostinger finding:** each database gets **one user with full rights**, and the API can't change that. So DB-1's separate read/write-only app user isn't possible in production. **This needs the owner's decision when the first production database is created** (an exception with mitigations, and how migrations run there). The remote-connection list is empty (DB-1), and no database exists yet.
- **COMPLIANCE.md created:** data classification (DB-6), the tables without `company_id`, and the database lockdown status.
- **Verified:**
  - typecheck and lint pass
  - **149 tests** and 2 Playwright tests pass, with zero warnings
  - `pnpm dev` with the database works: health is ok
- **Not committed yet.**

### T07 committed, T08 done: rate limiting and CSRF
- **T07 commit:** `b23fae0`, which passed the gitleaks hook.
- **New packages** (approved with the spec, all MIT, no install scripts):
  - `@fastify/cookie` 11.1.5
  - `@fastify/csrf-protection` 8.0.2
  - `@fastify/rate-limit` 11.3.0
- **Rate limiting (RATE-1):**
  - 100 requests per minute per IP, counted in MariaDB, and the count survives a restart (tested).
  - The 101st request gets 429 with `Retry-After`, and the security headers are on every answer.
  - If the store fails, requests are refused with 503 (fail closed).
  - Buckets hold an HMAC of the IP, never the IP itself, and IPv6 is counted per /64.
  - 404s and rejected writes count too.
  - Routes can set a stricter limit for themselves, which login will use.
- **CSRF (SES-3):** every POST, PUT, PATCH and DELETE needs the app's Origin (or `Sec-Fetch-Site: same-origin`) **and** a token from the signed, HttpOnly, SameSite=Strict cookie, which is `__Host-csrf` and Secure in production.
  - Missing, wrong or forged tokens get `403 CSRF_INVALID`. A foreign, lookalike or `null` Origin gets `403 FORBIDDEN`.
  - The route's handler never runs on a rejected request.
- **Logging (LOG-1):** `rate_limit_exceeded`, `rate_limit_store_unavailable`, `csrf_rejected` and `origin_rejected` are logged with the IP, user agent and request ID.
- **Secrets:**
  - **`COOKIE_SECRET`** is required outside tests (32+ characters), and a separate key is derived for each use.
  - **Local setup:** `pnpm db:setup` was renamed `pnpm setup:local`, and it now also generates the secret. The local `.env` has one, and the existing passwords were kept.
- **Development origin:** the default is now `http://127.0.0.1:5173`, the address Vite really serves on, so the Origin check matches.
- **Found by the tests:**
  - The plugin runs only one limiter per request, so a route's own limit was silently skipped. Routes with their own limit now use that one instead of the general limit.
  - One of my own test assertions about the hashes was wrong.
- **Clean-up:** the e2e tests now empty `erp_test` afterwards.
- **RATE-1 exception:** closed in the code. The live site gets it with the next deploy, which also needs `COOKIE_SECRET` typed into hPanel by the owner.
- **Verified:**
  - typecheck and lint pass
  - **182 tests** (incl. MariaDB) and 2 Playwright tests pass
- **Not committed yet.**
