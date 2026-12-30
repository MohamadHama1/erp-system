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

### T08 committed, T09: five switchable designs
- **T08 commit:** `921b746`.
- **Product context (Impeccable):** `PRODUCT.md` was written from the owner's answers:
  - Both audiences count equally: people running a business, and people judging the portfolio.
  - The demo company is a consulting / agency firm.
  - The voice is formal and precise.
- **Direction:** Impeccable rolled four directions: Blankett, DIN 5008 Letter, Metro Line Map and the category standard. The owner declined all four and asked for **five designs to switch between**, each like one of five reference dashboards the owner supplied.
- **The five designs:** the preview is `.impeccable/mocks/designs/index.html`, with switches for design, light/dark and LTR/RTL.
  1. **Soft:** frosted grey ground, a lime highlight on the active item, pastel figure tiles and large rounded corners. Font: Readex Pro.
  2. **Classic:** white and blue, round coloured icon badges, sparklines and a status bar at the bottom. Font: Inter.
  3. **Violet:** purple with orange, compact, square icon chips and an area chart. Font: Manrope.
  4. **Workspace:** an icon-only side rail, module tabs, and coloured markers and figures. Font: Noto Sans.
  5. **Sky:** sky-blue fills, grouped navigation with a breadcrumb, and trend pills. Font: Albert Sans.
- **Fonts:**
  - Arabic uses Noto Sans Arabic. Readex Pro has its own Arabic.
  - Every font is OFL and will be self-hosted.
  - A browser downloads only the fonts of the design in use.
- **How it's built:**
  - There is one set of screens. Each design is a set of tokens (colours, fonts, sizes, corners and shadows) plus a few layout switches: rail or full sidebar, tile layout and chart style.
  - So every module is built once and works in all five designs.
- **Defaults I chose (the owner can change them):**
  - Each user picks their design, and it's saved per user like the theme and language. The Owner sets the company default.
  - Every design has a light and a dark version.
  - Where a reference's colours failed WCAG 2.2 AA, they were adjusted. For example, Sky's active item keeps the bright sky blue but uses dark navy text instead of white.
  - The designs follow the references' style only. No logos, names or images were copied.
- **Contrast:** 402 colour pairs across the 10 design and theme combinations pass WCAG 2.2 AA. The smallest margin is 0.33.
- **Reference images:** kept locally in `.impeccable/references/`. That folder is gitignored because the images are other designers' work and the repo is public.
- **Scope change:**
  - `app.md` §5 (platform) now includes the five switchable designs.
  - T09 and T10 in `tasks/todo.md` were updated to match.
  - `PRODUCT.md` records the look as a brand commitment.
- **Approved:** the owner approved all five designs ("Approve all five"), including the defaults above.
- **Direction contract:** written to Impeccable's brief for the app shell (`.impeccable/surfaces/src-client-app-tsx.md`), which the later design reviews check the build against.

### T09 done: tokens, fonts and Tailwind for the five designs
- **New packages** (DEP-3 review: official maintainers, high weekly downloads, no install scripts):
  - `tailwindcss` 4.3.5 and `@tailwindcss/vite` 4.3.5 (MIT, Tailwind Labs), dev only
  - `@fontsource-variable/` `readex-pro`, `inter`, `manrope`, `noto-sans`, `albert-sans` and `noto-sans-arabic`, all 5.3.0 (fonts under OFL-1.1, packaged by the Fontsource project, no dependencies)
- **Tokens:** `src/client/styles/tokens.css` holds all five designs in light and dark.
  - The colour names follow shadcn/ui, so its components follow each design without changes.
  - `app.css` maps the tokens onto Tailwind utilities.
  - `designs.ts` lists the designs. Soft is the default until the Owner sets a company default.
- **Fonts:**
  - They're served from the app itself, never from a font CDN.
  - A visitor downloads only the font of their design, and only the character sets the page needs, out of 1.2 MB of font files on disk.
  - **English, Swedish and German:** one file of 24–47 KB.
  - **Arabic adds:** 22 KB in Soft (Readex Pro's own Arabic), or 162 KB of Noto Sans Arabic in the other four designs.
- **Found by the tests:** Vite inlined a small font file into the CSS as a `data:` URL, and the CSP blocked it (`font-src 'self'`). The existing Playwright CSP check caught it. Vite no longer inlines any assets.
- **Contrast test:** 633 checks over every token pair in all ten design and mode combinations. I broke two tokens on purpose to confirm the test fails, then restored them.
- **Audit (DEP-1 deferral):**
  - `pnpm audit` reports one **moderate** finding: GHSA-67mh-4wv8-2f99 in esbuild 0.18.20. It comes in via `drizzle-kit` → `@esbuild-kit`, a dev-only tool.
  - It was already in the committed lockfile and isn't caused by T09. The advisory was published after the T07 audit.
  - The flaw is in esbuild's development server, which drizzle-kit never starts, and nothing from it ships to the server.
  - **Review date:** at T11 (CI), or sooner if a drizzle-kit release drops `@esbuild-kit`.
- **Verified:**
  - typecheck and lint pass
  - **815 tests** (incl. MariaDB) and 2 Playwright tests pass
  - the production build has no inlined fonts and no external URLs
- **Next:** T10 (the app shell) builds the design switcher, navigation and theme on these tokens. It ends with Impeccable's finish review against the direction contract and `DESIGN.md`.
- **Not committed yet.**

### Data loss from OneDrive, and the restore
- **What happened:**
  - On 29 November 2026 at 02:42, about 30 seconds after OneDrive restarted, almost every file in this folder was deleted, including `.git` and `.env`. Nothing in the project deletes files.
  - OneDrive's cloud copy had nothing newer than 21:17 on 28 November (T02). Sync had stalled, probably on the tens of thousands of `node_modules` files, so restoring from OneDrive only brought back T01–T02 versions.
- **How it was restored:**
  - **T01–T08:** the exact tree of commit `921b746`, from a copy of the tracked files taken for the secret scan just before that commit (76 files, including the migrations and the lockfile).
  - **T09 and the start of T10:** replayed from the session transcript. Every edit after the T08 commit applied cleanly. The seven T10 translation files that survived on disk matched the rebuild byte for byte.
  - **Packages:** reinstalled at the exact versions used before. `node_modules` was deleted and reinstalled cleanly, because OneDrive had left it half gutted.
- **What changed:**
  - **Git history:** the five original commits can't be recovered. They're now one commit, `f69c317` ("restore the project as committed at T08"), with the T08 tree; its message lists the original hashes. T09 and the T10 work so far are uncommitted, as they were before.
  - **`.env`:** regenerated by `pnpm setup:local`. The local database users have new passwords, and there's a new `COOKIE_SECRET`.
  - **Lint fix (T10):** ESLint now knows `public/theme-init.js` is a plain browser script.
- **Verified after the restore:**
  - typecheck and lint pass
  - **841 tests** (incl. MariaDB) and 2 Playwright tests pass
  - the build's client bundle has the same content hash as before the loss
- **Backups outside OneDrive:** `C:\Users\moham\erp-backups\` holds a git bundle and the working tree (without `.env`).
- **Moved out of OneDrive (owner approved):** the project now lives in `C:\Dev\erp-system`.
  - Every file was compared with the old copy.
  - Typecheck, lint, the 841 tests, the build and the Playwright tests all passed there before the old copy was removed.
  - The old OneDrive folder is in the Windows Recycle Bin, and the owner confirmed OneDrive's deletion of its `node_modules`.
- **Still to do:** push to the public GitHub repo (T11), so there's a copy off this computer.

### T10 done: the app shell
- **New packages** (approved with the platform spec, DEP-3 review: official maintainers, millions of weekly downloads, no install scripts):
  - `react-router` 8.5.3, `i18next` 27.2.10, `react-i18next` 18.0.3, `@radix-ui/react-dropdown-menu` 2.2.1, `clsx` 2.1.1 and `tailwind-merge` 3.7.1 (all MIT)
  - `lucide-react` 1.82.0 (ISC)
- **Built:**
  - **Shell:** a sidebar from 1024 px (Workspace's 72 px icon rail), a native `<dialog>` drawer below that, and a top bar with the page title, the Appearance menu (design and theme) and the Language menu. The bell and account are placeholders for `notifications` and `identity`.
  - **Pages:** one lazy route group per page, each owned by its module. Every page shows a "coming in a later step" card, and unknown addresses show a not-found page inside the shell.
  - **Preferences:** the design, theme and language are saved per browser and applied before the first paint by `public/theme-init.js`, so there's no flash of the wrong look. Switching cross-fades the colours in 150 ms.
  - **Languages:** English, Swedish, German and Arabic. Arabic mirrors the whole layout. A first visit picks the browser's language.
- **Threat model (GEN-1):** recorded in `spec/SPEC-platform.md` before the code. Saved preferences are only used after an allowlist check. Radix menus run non-modal and the drawer is a native `<dialog>`, because Radix's modal mode injects a `<style>` tag that the CSP blocks.
- **Tests:**
  - **852 unit and database tests**, including:
    - the preferences and `theme-init.js` agreement
    - key parity across the four languages
    - source checks that fail on left/right CSS and on text written straight into components
  - **59 Playwright tests.** Every one fails on any page error, console error or CSP violation.
- **Found by the tests and screenshots, and fixed:**
  - The phone menu button showed on desktop in every design (a CSS order mistake); a test now checks it's hidden.
  - A skip-link test raced the first render.
  - The suite ran into its own rate limit (see the open question below).
- **Design review (Impeccable):** the finish reviewer and documenter usually run as separate agents. Because agents weren't requested, I ran their in-thread versions.
  - **Disposition `fix`:** one material fix. The colour fade was 200 ms, but the direction contract says 150 ms. It's fixed, and the follow-up verdict scored it resolved (`ship` for that fix).
  - The shell matches the approved preview in all five designs. The dashboard's contents (figure tiles, charts, tables, the greeting, search and filters, Workspace's module tabs) are not part of T10 and come with T53. The company name joins the brand and the status bar with `company`.
  - **Design system record:** `DESIGN.md` and `.impeccable/design.json` were written from the built code (North Star: "One Floor Plan, Five Interiors").
- **Open question for the owner (GEN-2, rate limits):** RATE-1 counts every request, including the page's static files (scripts, styles and fonts), at 100 a minute per IP. Each of those is also a database write.
  - One page load is about 8 requests, so a small office sharing one IP could hit the limit in normal use.
  - **Recommended:** keep the limit on `/api` and the HTML page, but don't count requests for built static files.
  - This changes a rate limit, so it needs your approval.
- **Verified:**
  - typecheck and lint pass
  - 852 tests and 59 Playwright tests pass
  - `pnpm audit` shows only the moderate drizzle-kit finding deferred to T11
- **Not committed yet** (T09 and T10).

### T09 and T10 committed, and the static-file rate-limit change
- **Commit:** `2b6c778` holds T09 and T10, and passed the gitleaks hook.
- **Approved by the owner (GEN-2):** built static files no longer count toward RATE-1's general limit of 100 a minute per IP.
  - **Exempt:** only an exact GET or HEAD for a file that exists in the build, which is listed once at startup (`listStaticFiles` in `http/static.ts`).
  - **Still counted:** the HTML page, the API, missing files, dotfiles, POSTs to a file path, and any other spelling of a path (a doubled slash, different capitals).
  - **Tests (written first):** 150 requests for a built file all succeed and leave the API's 100-request budget untouched. Each counted case still gets 429 on request 101.
  - **Records:** the RATE-1 table and the Exceptions table in `security_Rules.md`. The exception is reviewed when `identity` adds logins, or on 29 May 2027.
- **e2e:** each test keeps its own client address. Even without static files, the 59 tests would share one 100-a-minute bucket.

### T11: CI on GitHub
- **Repository:** the owner installed the GitHub CLI (2.106.0, MIT, through winget) and signed in. Claude created **https://github.com/MohamadHama1/erp-system**: public, no licence (as decided), and no README.
- **Before the first push:** a full-history gitleaks scan found no leaks (GIT-1).
- **CI** runs on every push and pull request: frozen install with scripts blocked, typecheck, lint, gitleaks over the full history, `pnpm audit --prod`, knip, MariaDB plus all tests, build, a check that the build holds no secrets, and the Playwright tests.
  - Everything outside the repo is pinned: actions to commit SHAs, gitleaks to a checksum, and MariaDB to a digest.
  - The workflow can only read the repo and uses no secrets.
- **New packages:** `knip` 6.49.0 (ISC, about 30 million weekly downloads) for DEP-2.
- **Found by CI, and fixed:**
  - **Database logins refused:** the test logins reached MariaDB from Docker's network address, so the localhost-only users were refused. MariaDB now runs on the runner's network.
  - **Menu bug:** reopening a menu during its closing animation broke it (PR #3). Menus now close at once, with a regression test.
- **Dependabot:**
  - It proposed `@types/node` 26 (#1). That's now ignored, because the types follow Node 24, and Dependabot closed #1 itself.
  - #2 (`lucide-react` 1.83) was asked to rebase onto the fixed `main`.
- **Approved by the owner, and applied:**
  - **Branch ruleset on `main` and `production`:** pull requests only, the CI check must pass on an up-to-date branch, no force pushes or deletion, and no bypass.
  - **Dependabot alerts and security updates:** on. Secret scanning and push protection were already on.
- **Proof:** PR #4, with a deliberately failing test, was blocked and closed unmerged. PR #3 passed CI and was merged (`500a14d`), on the owner's go-ahead.
- **Auto-fix** is on for this session's PRs: the app wakes Claude on CI failures, conflicts and review comments.
- **Still open in T11:** linking Hostinger to `production`. The connector's link deploys at once, so it waits for the first real deploy, which needs the production database (DB-1, still open), `COOKIE_SECRET` typed into hPanel by the owner, and the owner's approval.

### Plan change: a multi-company service with a public website (approved)
- **The owner's request:**
  - a public **landing page** whose header and hero lead to sign-in: the company first, then the employee
  - the page shows the services, with a bold design and lots of animation, using taste-skill, Impeccable, Emil Kowalski's skills and the Figma connector
  - **many companies** use the service; each company gives its employees accounts with permissions
  - **at the end**, companies pay for their accounts and get **their own subdomain**
  - It's mostly for the CV: to show a complete service can be built.
- **How it fits the plan** (`tasks/plan.md`, `tasks/todo.md` and `app.md`, waiting for the owner's approval):
  - **Phase 3 becomes "identity and companies":**
    - the tenancy model and a new Critical rule, TEN-1 (tenant isolation), in the T17 spec
    - company sign-up replaces the setup wizard (T18)
    - a scoped data layer with cross-company tests (T18a)
    - workspace-first sign-in (T19)
    - the Owner creates employee accounts with roles (T21)
  - **Phase 3b: the public website** (T24a design in Figma, T24b build, T24c end-to-end).
  - **Phase 10, after V1: the paid service:**
    - the billing spec (T60)
    - an operator console (T61)
    - Stripe subscriptions in test mode (T62)
    - a subdomain spike (T63) and a subdomain per company (T64)
    - security pass 5 (T65)
  - **New module ids:** `website` and `billing`.
- **Why tenancy comes now:** login doesn't exist yet. Every table already has a `company_id`, so designing many companies in before T17 costs little. Adding them later would mean reworking every module.
- **Recommendations, in plan.md Open questions 3–7:**
  - workspace-first sign-in with each person's own login, and no shared company password
  - `/c/<workspace>` until subdomains exist
  - Stripe in **test mode** only
  - subdomains shown for free on `*.localhost`, because a public one needs a paid domain
  - the website in all four languages
- **Free-only rule:** taking real payments and buying a domain would both cost money. They stay the owner's decision at T60 and T63; nothing paid is planned without it. GSAP is left out because its licence isn't open source. Motion and three.js (MIT) are used instead.
- **Approved by the owner** ("Approve the plan"), including the recommendations for Open questions 3–7:
  - workspace-first sign-in with each person's own login
  - `/c/<workspace>` until subdomains exist
  - Stripe test mode only
  - subdomains shown on `*.localhost`, with a paid domain left as a later decision
  - the website in all four languages

### T12: the jurisdiction spec (approved)
- **What it covers:** `spec/SPEC-jurisdiction.md` is the contract for every Swedish and German rule:
  - the `Jurisdiction` interface and `getJurisdiction(country)`
  - dated values (`validFrom`, `validTo`, an official source)
  - money in integer minor units and VAT per rate on the net sum, with worked examples
  - validators for company, VAT, tax and bank numbers
  - public holidays (Swedish national days, German nationwide days plus each state)
  - invoice rules, exemption notes, leave minimums, retention periods and legal pages
  - how values are kept current, how a country is added, the tests, the threat model and the acceptance criteria
- **Sources:** every value in app.md §2's country table links to an official source (Skatteverket, riksdagen.se, BFN, BMF, gesetze-im-internet.de, BZSt, Bankgirot, SWIFT).
- **Approved by the owner** ("Approve the spec"), with the recommendations for the open questions:
  - **Swedish sole traders are allowed.** Their organisation number is their personal identity number, so it's classed as personal data.
  - **German e-invoicing is deferred.** German invoices show a short notice that structured e-invoices (XRechnung, ZUGFeRD) are planned. PDF invoices to German businesses are allowed until 2026-12-31, or 2027-12-31 for smaller companies; ZUGFeRD is looked at again in the `sales` spec (T37).
  - **Holidays that only apply in some towns** (for example the Augsburger Friedensfest) are off by default; a company can turn them on.

### T13: country packs, money and VAT (built)
- **The coverage tool:** the owner approved `@vitest/coverage-v8` 5.1.2 ("Yes, add it"). It and the 11 packages it brings in are all MIT, and it's a dev dependency only.
  - `pnpm test:coverage` runs every test with coverage, and CI now uses it.
  - Every file in `src/shared/jurisdiction/` must reach 100% on every measure. A run with only some of the tests was checked to fail.
- **What's built** in `src/shared/jurisdiction/`:
  - `getJurisdiction('SE' | 'DE')`: an unknown code is a type error, and throws if it gets past the types.
  - The Swedish and German packs: currency, time zone, VAT rates as dated values with official sources, and the small-business exemption limits.
  - `calculateTotals`: integer-only math, with BigInt inside so nothing rounds by accident. Lines are rounded half away from zero, VAT is rounded once per rate on the net sum, and anything past the safe integers throws.
  - The spec's five worked examples pass. A seeded check of 500 generated invoices shows every amount is a whole number, the parts add up, and a cancellation mirrors its invoice to the öre.
  - The freshness tests (spec §9), which fail when:
    - a source is more than 12 months past its check date
    - a value ends within 90 days with nothing after it
    - two values for the same thing overlap
    - a source isn't an official site over HTTPS
- **Checked against the law while building:**
  - ML (2023:200) took effect on 2023-07-01, so the Swedish rates start there.
  - § 28 UStG had 16% and 5% from 2020-07-01 to 2020-12-31, so the German 19% and 7% start on 2021-01-01.
  - The Swedish law already sets food back to **12% from 2028-01-01** (9 kap. 3 § in its 2028 wording, Lag 2026:118), so the pack has that entry and food doesn't run out at the end of 2027. The spec now says so.
- **Spec updates (no change in scope):** §2 lists the two lookups that were added (`rateTable` and `rate(id, on)`), §9's example and §11's package line are updated, and §15's two T13 lines are ticked.
- **Test fix outside T13:** two existing tests that start a process (the server start-up test and the INP-3 ESLint test) sometimes passed Vitest's 5 s limit when the whole suite ran at once. They now get 30 s. Four full runs in a row passed.
- **INP-4:** the server-side math exists now. Its "Done when" (a changed price or a negative quantity can't change what's charged) is proved with the invoice API in T43.

### T14: ID and bank validators (built)
- **What's built** in `src/shared/jurisdiction/validators.ts`. Each check returns the number in its standard written form, or a reason code (`format`, `length` or `check-digit`). None throws or repeats the input, because an organisationsnummer can be a sole trader's personnummer.
  - **Organisationsnummer:** 10 digits and a Luhn check digit. Sole traders' numbers pass (Open question 1).
  - **Momsregistreringsnummer:** `SE`, a valid organisationsnummer, then `01`.
  - **USt-IdNr.:** `DE` and 9 digits, format only.
  - **Steuernummer:** 10–13 digits grouped by `/` or spaces, kept as the Finanzamt writes it (format only).
  - **IBAN:** the exact length for Sweden (24) and Germany (22), check digits 02–98, and mod-97. Other countries' IBANs are accepted within ISO 13616's limits.
  - **BIC:** 8 or 11 characters.
  - **Bankgiro:** 7 or 8 digits and the mod-10 check digit, checked against Bankgirot's own document and examples.
  - **Plusgiro** isn't checked, as the spec says.
- **In the packs:** each has `validators` with `taxNumber`, `vatNumber`, `iban` and `bic`. Sweden also has `bankgiro`. Other modules ask the pack and never check the country.
- **Tests:** valid and invalid examples for every check, using official samples and the numbers Skatteverket and Bankgirot publish about themselves (company numbers, not personal data).
  - The sole-trader example has day 00, so it can't be anyone's real personnummer.
  - Three deliberate bugs (no 02–98 rule, wrong mod-10 weights, no German IBAN length) were each caught by the tests.
  - Coverage is still 100% in jurisdiction.
- **Not fetched:** SWIFT's site refuses automated downloads (HTTP 403), so the IBAN registry and BIC rules couldn't be read. That's why other countries' IBANs only get the general limits. If the owner downloads the registry PDF, every country's exact length can be added.
- **Spec updates (no change in scope):** §5 records the reason codes, the `validators` fields in each pack, the sole-trader rule, the IBAN fallback and the BIC pattern. §15's validator line is ticked.

### T15: public holidays (built)
- **What's built** in `src/shared/jurisdiction/holidays.ts`:
  - Each pack's `holidays(year, options)` gives a company's days off for 2023–9999, in date order.
  - Each day has a stable id (for the four languages), its official name, where it applies (`national`, `state` or `some-municipalities`), whether it's a public holiday or de-facto, and the law it comes from.
  - Easter is calculated with the Gregorian computus, never hardcoded.
- **Sweden:** the 13 days in Lag 1989:253, plus midsommarafton, julafton and nyårsafton, which are on by default and can be switched off. Semesterlagen 3 a § treats those three like Sundays for annual leave, so it's now their source.
- **Germany:**
  - the nine days every state has, plus each state's own days
  - town-only days (Mariä Himmelfahrt and the Augsburger Friedensfest in Bayern, and Fronleichnam in parts of Sachsen and Thüringen) are off until the company switches them on
  - without a state, only the nine
- **Checked against the law:** all 16 state holiday laws were read on their official sites, and each matches the spec's table.
  - **New from that check:** Berlin's one-off days, 8 May 2025 (80 years since the liberation) and 17 June 2028 (75 years since the 1953 uprising). Both are in the pack, and the spec now lists them.
  - The BMI site refused an automated read but loaded in the browser, and a few state portals needed their own search, but every state law was read in the end.
- **Tests:**
  - Easter for every year in the PTB's table (1980–2031).
  - Every day for 2025–2030 in Sweden and in all 16 states, with the expected dates worked out from the laws' rules, not from the code.
  - The options, odd years and states, and date order up to 9999.
  - Five deliberate bugs were each caught, including Bremen without Reformationstag and Fronleichnam a day late.
  - Coverage is still 100% in jurisdiction.
- **Freshness:** the 12-month source check now covers every holiday law, and the list of official sites includes the 16 state law portals.
- **Spec updates (no change in scope):** §6 records the result fields, the options, the 2023 start, the sources for the de-facto days, the Berlin one-offs and that all 16 states were checked. §15's holidays line is ticked.

### T16: invoice rules, leave, retention and legal pages (built)
- **Invoice rules** (`src/shared/jurisdiction/invoice-rules.ts`):
  - Every item in ML 17 kap. 24 § (17 points) and § 14 Abs. 4 UStG (10 points), quoted word for word with its paragraph, plus F-skatt (SFL 10 kap. 12 §) and the GmbH details (§ 35a GmbHG).
  - Each says when it applies. `fieldsFor(situation)` gives the fields one invoice needs. Items V1 never issues (reverse charge, self-billing, margin schemes) are listed but never required.
  - Differences the law sets:
    - Germany always needs the supply date; Sweden only when it differs.
    - A Swedish company under momsbefrielse has no VAT number to print; a Kleinunternehmer still has a Steuernummer.
- **Notes, in Swedish, German and English:**
  - **Momsbefrielse:** "Försäljningen är undantagen från momsplikt enligt 18 kap. 4 § mervärdesskattelagen." It combines Skatteverket's wording with the reference the law asks for.
  - **F-skatt:** "Godkänd för F-skatt".
  - **Kleinunternehmer:** "Für diese Leistung gilt die Steuerbefreiung für Kleinunternehmer (§ 19 UStG)."
- **A change to the approved spec, approved by the owner ("Commit and open PR", with the new German note):**
  - The German note no longer reads "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet."
  - Since 2025, § 34a UStDV asks for a note that the Kleinunternehmer exemption applies, and T16 asks for official wording, so the note takes the regulation's own words.
  - The BMF's 2025 letter accepts any clear wording (its example is "steuerfreier Kleinunternehmer"), so the old sentence wasn't wrong, just not official wording.
- **Minimum leave** (`leave.ts`): Sweden 25 days, or 5 days in a year the employment starts after 31 August (Semesterlag 4 §). Germany 24 × working days / 6, which is 20 on a five-day week (§ 3 BUrlG).
- **Retention:** Sweden 7 years for everything (BFL 7 kap. 2 §). Germany 8 for vouchers, 10 for books and 6 for letters (§ 147 Abs. 3 AO, as amended in 2025).
- **Legal pages:** Sweden an integritetspolicy (GDPR Art. 13). Germany a Datenschutzerklärung and an Impressum (§ 5 DDG).
- **Every text was read on its official site:** riksdagen.se, Skatteverket, gesetze-im-internet.de, the BMF and EUR-Lex.
- **Tests:**
  - Each country's field list, order and wording, the situations, the notes, leave, retention and the legal pages.
  - Five deliberate bugs were each caught, including German vouchers kept 10 years and leave scaled to a five-day week.
  - Coverage is still 100% in jurisdiction, and the freshness tests now cover every new source.
- **Not in T16:** the notice on German invoices that structured e-invoices are planned (Open question 2). It's app wording, so it comes with the `sales` spec (T37).
- **Checkpoint B:** 100% coverage and a source for every value are ticked. The owner's review is what's left.

### Checkpoint B: jurisdiction (approved)
- **Done:** T12–T16, merged as PRs #7–#11. `src/shared/jurisdiction/` holds:
  - the country packs, with VAT rates as dated values and the money and VAT math
  - the ID and bank checks
  - public holidays for Sweden and all 16 German states
  - invoice fields and notes, minimum leave, retention and legal pages
- **Checks:** 100% coverage, enforced in CI. Every value links to an official source checked on 2026-11-29, and the freshness tests fail when a source is over a year old or a value runs out with nothing after it.
- **Changes from the approved spec, all recorded above:**
  - Sweden's food VAT returns to 12% from 2028
  - Berlin's one-off holidays (8 May 2025, 17 June 2028)
  - the German Kleinunternehmer note in § 34a UStDV's words (approved by the owner)
- **Approved by the owner** ("Approve Checkpoint B"). app.md §5's jurisdiction criteria are ticked.
- **Next:** Phase 3, identity and companies, starting with the T17 spec.

### T17: the identity spec (approved)
- **What it covers:** `spec/SPEC-identity.md`:
  - **tenancy:** companies as workspaces at `/c/<workspace>`, one scoped data layer, and the new Critical rule TEN-1
  - **company sign-up:** email verification first, with the same answer for known and unknown emails
  - **sign-in:** the workspace, then each person's own email, password and TOTP code. Sessions are bound to one workspace, with idle and total limits, and the Owner gets the admin limits.
  - **2FA** for every role, with backup codes and re-authentication for destructive actions
  - invitations, password reset, the permission matrix as code, the security log and its alerts
  - rate limits, the threat model and the acceptance criteria
- **Better Auth checked** against every AUTH, SES and ADM rule, using its docs and its source:
  - **Used for:** passwords (Argon2id), sessions and TOTP.
  - **Our own code for:**
    - sign-up verification, because its token is a reusable JWT
    - password reset, because new requests don't cancel older links
    - companies, memberships and invitations
    - the `__Host-` cookie, because it always adds `__Secure-`
    - the idle and total timeouts
  - **Off:** its own HTTP endpoints, rate limiter and telemetry.
- **Approved by the owner** ("Approve the spec"), with the recommendations for the five open questions:
  1. Better Auth, with an **AUTH-4 exception**: backup codes stored encrypted with a dedicated AES-256-GCM key, not hashed, because the library decrypts them to compare. It's in security_Rules.md's Exceptions, for review by 2027-11-29.
  2. One account per person, with a membership and role in each company.
  3. The breached-password check uses a list kept in the repo, with no network calls (licence checked when it's added).
  4. Bot protection on sign-up with a honeypot, a minimum fill time, the rate limit and email verification. No CAPTCHA service.
  5. "New country" alerts use DB-IP's free country database locally (CC BY 4.0), with its credit line on the legal pages.
- **Also recorded:**
  - TEN-1 is in security_Rules.md §3, with its compliance mapping.
  - app.md §5 now says sign-up takes the workspace address; the postal address is part of the company profile.
  - T17 is ticked.
- **Next:** T18, company sign-up. Each new package (`@node-rs/argon2`, `better-auth`, `nodemailer`, a QR code library, the password list) still needs the owner's approval and a licence check when its task adds it.

### T18: company sign-up (built)
- **Approved by the owner before building:**
  - **Packages:** `@node-rs/argon2` 2.2.2 (MIT) and `nodemailer` 10.6.1 (MIT-0). Nodemailer moved forward from T21, because sign-up sends the first email.
  - **The breached-password list:** SecLists' `xato-net-10-million-passwords-100000.txt` (MIT), downloaded into `data/` with its licence and SHA-256. A test fails if the file changes.
  - **Scope:** T18 ends at "Your company is ready". Signing in comes with T19 and 2FA setup with T20.
- **What's built:**
  - **The page:** `/signup`, in all four languages.
    - It checks the workspace address as it's typed: free, taken, a look-alike, the wrong format, or reserved.
    - Errors show next to the right field.
  - **The emails:** "Check your email", then a link that lasts 24 hours and works once (AUTH-7). Its token is in the link's `#fragment`, so it never reaches a server log.
  - **Following the link** creates the company, the Owner (password hashed with Argon2id, AUTH-2) and their Owner membership in one transaction. The first person to confirm an address gets it.
  - **Passwords (AUTH-3):** 12 to 128 characters, not on the breached list (also after removing trailing digits and symbols, so `Password1234!` is refused), and not built from the person's or company's details.
  - **The same answer** whether or not the email already has an account (AUTH-5). An existing account gets a warning email instead of a link.
  - **Free bot protection:** a hidden field, a 3-second minimum, 5 sign-ups an hour per IP, and the email check itself.
  - **The tables** `users`, `accounts` (shaped for Better Auth), `companies`, `memberships` and `signup_requests`. Every column is classified in COMPLIANCE.md.
  - **The browser's API client** (`lib/api.ts`), with the CSRF token and typed errors.
- **Found and fixed on the way:**
  - **The CSP:** in the production build, Zod's check for `new Function` set off a CSP violation. The browser build now runs Zod "jitless". The browser tests caught it; the dev server doesn't send the CSP.
  - **`pnpm dev`:** the API server took the port meant for Vite when a tool set `PORT`. It's now always 3000, where Vite's proxy points.
  - **Test cleanup:** the database test helpers now switch off foreign-key checks when they empty or drop tables, now that tables refer to each other.
- **Tests:**
  - **API tests:** 31 against the test database (every path and rule above).
  - **Unit tests:** the address rules, passwords, tokens, emails, the API client and the config.
  - **Browser tests:** sign-up to "ready" with the email read from Mailpit, and the Arabic form on a phone. CI now runs Mailpit 1.34.0, pinned by digest, for them.
- **Next:** T18a, tenant isolation (the scoped data layer and the cross-company test sweep), then T19, sign-in with Better Auth (its package needs the owner's approval).

### Dependency updates #15–#22 (merged 2026-12-09)
- **The owner asked** to start with #15, then said "review then merge 17 to 21 if there is no problem", and later "Yes, merge #22".
- **Each was reviewed before merging:**
  - the changelog
  - who published it and whether it has provenance
  - that the lockfile hash matches npm
  - install scripts and new dependencies
  - GitHub advisories
  - the 1-day cooldown
- **Each was rebased and tested in CI before merging:** `@fastify/helmet` 13.2.1, `mysql2` 3.26.1 (with a batch of security fixes), `i18next` 27.2.11, `nodemailer` 10.6.5, `@vitejs/plugin-react` 6.3.1, `minimatch` 11.0.12, `cross-spawn` 7.1.2, and `actions/setup-node` 7.2.0.
- **A lesson:** Dependabot moved #19 and #21 to newer versions right after their review, and those versions were reviewed only after merging. Both were fine. Versions are now checked again just before each merge.
- **`cross-spawn` 7.1.2** fixed three Windows command-injection advisories in ESLint's dependencies.
  - `pnpm audit --prod` is clean.
  - The only dev finding left is esbuild's moderate development-server advisory through drizzle-kit, which we don't run.
- **Next for dependencies:** `mysql2` 3.26.2–3.26.4, released 2026-12-09 with security fixes, once they're past the cooldown.

### T18a: tenant isolation (built)
- **The scoped data layer:** `forCompany(db, companyId)` in `modules/identity/scope.ts`.
  - It hands out Drizzle's own query builders, with the company added to every `WHERE`, join, count, update and delete. Drizzle keeps only the last `.where()`, so the company is added on every call.
  - It refuses anything that could reach past the company: rows that name a company, moving a row to another company, upserts, right, cross and lateral joins, `union` and the other set operators, raw SQL and tables without `company_id`.
  - Found in the final review: `union` could run an unscoped query, built with Drizzle's `QueryBuilder`, through the scope. That's now refused and tested, and ESLint keeps `QueryBuilder` out of modules.
  - **Left to code review:** SQL written by hand inside a `sql` template, such as a subquery, which the scope can't see into.
- **A lint rule** keeps the raw database client, `mysql2`, Drizzle's driver and its `QueryBuilder` out of every module except the database layer, identity, the rate limiter and the start-up files. A test proves it fires.
- **The TEN-1 sweep** (`tests/tenancy.db.test.ts`) finds every company table in the schema by itself. Company A's scope then tries to read, list, count, change and delete company B's rows, by ID and by filter, and to write rows for B.
  - It also checks that every table without `company_id` is in COMPLIANCE.md §2, that IDs are random, and that every route is classified.
  - The app now keeps a list of its routes for this, and T23's permission sweep will use the same list.
- **Seed data** (`pnpm db:seed`): Nordvik & Lund AB (SE) and Bergmann Haustechnik GmbH (DE), with fictional people under `.example`. One bookkeeper is in both companies. It's safe to run again.
- **Not yet:** the tenant resolver and the session check on `/c/<workspace>` come with sign-in (T19). The per-route checks start with the first company routes.
- **Tests:** 1,384 passing. The scope tests caught each of three deliberate breakages.
- **Next:** T19, sign-in with Better Auth. Its package needs the owner's approval first.

### T19: Better Auth approved (2026-12-09)
- **The owner approved** adding `better-auth` 1.7.30 ("Yes, add Better Auth"), after reviewing the package and what it pulls in. It's saved as an exact version.
- **The version:** the spec was checked against 1.7.29. The one release since then only fixed plugins we don't use (JWT, passkeys, OAuth, admin).
- **What it adds:** 17 packages:
  - Better Auth's own core, utilities, telemetry, five database adapters, `better-call` and `@better-fetch/fetch`
  - `@noble/hashes` and `@noble/ciphers`, `jose`, `kysely`, `nanostores`, `defu` and `rou3`
- **The checks:**
  - All 18 are MIT-licensed, none runs an install script, and none has a known advisory.
  - 16 have provenance. `defu` and `rou3` are older releases from a long-standing UnJS maintainer.
  - The lockfile hashes match npm, and `pnpm audit --prod` is clean.
- **Telemetry:** the source shows it sends nothing unless it's switched on in code or through an environment variable, and given an address to send to. The config sets it off anyway, and a test checks that the app makes no outbound calls.
- **Past advisories:** most were in features we don't use (OAuth, magic links, the organisation plugin, its rate limiter). Two matter for our design:
  - **A 2FA bypass through its session cookie cache** (fixed in 1.4.9). Our config keeps that cache off.
  - **IPv6 addresses getting around its rate limiter.** We use our own limiter instead.

### T19: sign-in, logout and sessions (built, 2026-12-10)
- **Built as specified** (SPEC-identity §7, "As built in T19"):
  - step 1, the workspace address, at `/login`, with "Forgot your workspace?", which emails a link to every workspace for that address and always answers the same (AUTH-5)
  - step 2, the person's own email and password, at `/c/<workspace>/login`
  - sessions tied to one workspace: A's session is refused in B (TEN-1)
  - the session guard on every non-public route, with the idle and total limits by role (SES-2), and the cookie flags (SES-1)
  - logout, and the account menu in the top bar
  - the login rate limit and the account slowdown, with an email to the account's owner (RATE-1)
  - every page in English, Swedish, German and Arabic
- **Decisions made while building:**
  - An unknown workspace on the sign-in step gets 404, because step 1 already shows whether an address exists.
  - A session for another workspace is refused but kept, because it's still valid in its own workspace.
  - Signing in ends the browser's previous session only once the new one has started, so a failed sign-in signs nobody out.
  - The slowdown counts unknown emails too, so it can't show whether an account exists.
  - The sign-up link now signs the new Owner in, as §6 planned for T19. It goes through a small server-only endpoint inside the same membership check.
  - `/` opens sign-in until the website is built (T24a).
  - The browser keeps the workspace address it last signed in to, so an ended session can say "Your session ended". The session itself stays in an `HttpOnly` cookie.
- **Found in the final review:** a burst of sign-in tries sent at the same moment from many addresses could get past the account slowdown, and could fail with a 500. Each try is now counted as it starts, and a correct password resets the count. A test of 8 tries at once was written first and failed before the fix.
- **New table** `login_throttles`, keyed by a keyed hash of the email (pseudonymised), as planned in §13. Recorded in COMPLIANCE.md.
- **The browser tests** now sign in first: the e2e setup seeds the two demo companies with a test password, in the test database only.
- **Tests:** 1,466 unit and database tests and 75 browser tests pass. Typecheck, lint, formatting and knip are clean.
- **Not yet:** 2FA (T20), the password reset link (T22), the LOG-3 alert (T24), and a demo password for `pnpm db:seed` (the owner's call).

### Dependabot alert #1: esbuild 0.18.20 removed (2026-12-10)
- **The alert:** GHSA-67mh-4wv8-2f99, moderate. esbuild 0.24.2 and older let any website read files from esbuild's development server (`serve`). It came in through `drizzle-kit` 0.31.11 → `@esbuild-kit/esm-loader` → `@esbuild-kit/core-utils` → esbuild 0.18.20. This is the DEP-1 deferral recorded at T09.
- **Why Dependabot called it runtime:** `better-auth` lists drizzle-kit as an optional peer, and pnpm fills it with our dev copy. `pnpm audit --prod` was already clean.
- **Checked in the code:**
  - drizzle-kit 0.31.11 lists `@esbuild-kit/esm-loader` but never loads it. It uses its own esbuild 0.25 through tsx.
  - Its only `serve` call is Drizzle Studio's web server, not esbuild's.
  - Nothing else in the project loads `@esbuild-kit`. Both of its packages are deprecated on npm.
- **Upgrading drizzle-kit doesn't help yet:** 0.31.11 is the latest stable release. The 1.0 releases drop `@esbuild-kit`, but 1.0 is still a release candidate and needs drizzle-orm 1.0.
- **The owner chose** to remove the unused packages ("Remove esbuild-kit (A)"), over forcing a newer esbuild into them or dismissing the alert.
  - An override in `pnpm-workspace.yaml` drops `@esbuild-kit/esm-loader` from drizzle-kit 0.31.11.
  - It removes 6 packages, including esbuild 0.18.20, plus 22 platform binaries. It adds nothing, so there's no new licence to check.
  - It matches 0.31.11 only, so the next drizzle-kit upgrade gets checked again.
- **Verified:** `pnpm db:generate` (also a scratch migration, then deleted), `pnpm db:migrate` on the app and test databases, `pnpm build`, 1,466 tests, typecheck, lint and knip. The full `pnpm audit` is now clean, dev included.

### T20: uqr approved (2026-12-10)
- **The owner approved** adding `uqr` 0.1.3 for the setup QR code ("Yes, add uqr (Recommended)"). It's saved as an exact version.
- **The checks:** MIT-licensed, from UnJS, with no dependencies and no install script. The lockfile hash matches npm, and `pnpm audit --prod` is clean.
- **Why this one:** it gives the QR code as a grid of dots, which the page draws as SVG itself. There's no canvas, inline script or inline style, so it works under the strict CSP.

### T20: two-step sign-in (built, 2026-12-10)
- **Built as specified** (SPEC-identity §8, "T20: design and threat model" and "As built in T20"):
  - 2FA is required at the first sign-in, for every role. Until it's on, a session reaches only who am I, logout and setup.
  - setup with a QR code, the key as text and one code to confirm, then 10 backup codes shown once, to download or copy
  - the sign-in code step, with a backup code instead
  - re-authentication, and new backup codes only within 5 minutes of it (ADM-2)
  - "Two-step sign-in" in the account menu
  - every page in English, Swedish, German and Arabic
- **Decisions made while building:**
  - **Setup and backup codes are our own code** (`two-factor.ts`). Better Auth's own endpoints for both ask for the password again, and the sign-up link has none. The plugin still checks every code, including the first.
  - **The 2FA pages sit outside the app shell**, in the frame of the sign-in pages: setup comes before the app, and new backup codes are a short, focused task.
  - **Refusing a TOTP code that was already used** within its 90 seconds is deferred (app.md §13). Better Auth doesn't remember used codes.
- **Found while building:** with a session cookie present, Better Auth checks a code against that session's person. A browser still signed in as someone else could have finished another person's sign-in with its own code. The code step now sends Better Auth only the step's own cookie, and three tests catch the mistake.
- **Found in the final review:** a setup started in another tab, in the instant between the plugin's two writes that turn 2FA on, could have swapped the key that had just been confirmed. Setup now checks both writes inside its row lock. The test was written first and failed before the fix.
- **New table** `two_factors` (the key and backup codes, encrypted), plus `users.two_factor_enabled` and `sessions.reauthenticated_at`. Recorded in COMPLIANCE.md.
- **The sweeps:** the TEN-1 sweep covers the five new routes, and a new ADM-2 sweep checks that every route needing a session refuses one without 2FA.
- **The browser tests:** every demo person gets the same test 2FA key in the e2e database, and a helper adds a new person without 2FA for the setup tests.
- **Fixed after the preview (the owner's "Yes, fix it"):** the "Your company is ready" page named the company by its workspace address. `POST /api/signup/verify` now also answers the company's name, and the page shows it as typed.
- **Tests:** 1,548 unit and database tests and 83 browser tests pass. Typecheck, lint, formatting and knip are clean.
- **Not yet:** another Owner resetting someone's lost 2FA (T21 and T23), the email when 2FA locks (T24), and a demo password and 2FA key for `pnpm db:seed` (the owner's call).

### T21: invitations, roles and switching accounts off (built, 2026-12-11)
- **The request:** "Yes, start T21".
- **Built as specified** (SPEC-identity §9, "T21: design and threat model" and "As built in T21"):
  - the Owner invites an email with a role; the link works once, for 7 days
  - a new person sets a name and password, then 2FA; someone with an account joins with their password and code
  - the Owner changes roles and switches accounts off and on; switching off or a new role ends that person's sessions in the company
  - the members page, `/invite`, and "Members" in the account menu, in all four languages
- **Decisions made while building:**
  - **`members:manage`** is the first permission in `src/shared/identity/permissions.ts`, held by the Owner only. T23 adds the rest of the matrix.
  - **Re-authentication** (a code from the last 5 minutes) is needed to invite or resend to an Owner, to change a role, and to switch an account off or on. Switching on was added because it gives access back.
  - **New rate limits (GEN-2), approved by the owner ("Approve the limits"):**
    - 20 invitations and resends per hour per company, so the app can't be used to send bulk email
    - 10 per 15 minutes per IP each for opening (lookup) and accepting an invitation, as for the sign-up link
  - **No "last Owner" refusal is needed:** the person acting must be an active Owner, checked under a lock, and can't change their own membership, so one always remains.
  - **Moved to T23:** another Owner resetting someone's lost 2FA.
  - **Moved to T24:** the LOG-3 email when an Owner role is granted or removed. T21 logs the event now.
- **Found while building:** two accepts of one link at the same moment gave one success and one 500 (MariaDB's snapshot check). Using up the link is now the first statement in its transaction, and the second accept gets a clean 410.
- **New table** `invitations` (migration 0004). Recorded in COMPLIANCE.md.
- **Tests:** 1,622 unit and database tests and 87 browser tests pass. Typecheck, lint, formatting, knip and `drizzle-kit check` are clean. Twelve deliberate breakages of the security checks were each caught.

### T22: password reset (built, 2026-12-11)
- **The request:** "Yes, start T22".
- **Built as specified** (SPEC-identity §9, "T22: design and threat model" and "As built in T22"):
  - "Forgot your password?" on the sign-in page, an email with a link that works once for 30 minutes, and a page to choose the new password
  - a new request cancels older links; the change ends every session in every workspace, and any sign-in waiting for its code
  - an email saying the password changed, with a link to reset again if it wasn't them
  - all of it in English, Swedish, German and Arabic
- **Decisions made while building:**
  - **The reset is for the account,** not a workspace, because a password belongs to the person. The pages live outside the workspaces: `/login/reset` and `/password-reset`.
  - **Nobody is signed in by a reset.** 2FA still applies at the next sign-in, so access to the mailbox alone doesn't open the account.
  - **The link is made after the answer** for an email with an account. So every email gets the same answer, after the same work (AUTH-5).
  - **A lookup route** shows whose password is changing, and gives password managers the email.
  - **A link is deleted when it's used,** so the planned `usedAt` column isn't needed.
  - **The sign-in slowdown for that email is cleared** by a reset.
  - **New rate limits (GEN-2), approved by the owner ("Approve the limits"):** opening a reset link (lookup) and setting the new password, 10 per 15 minutes per IP each, as for the invitation and sign-up links. Asking for a link uses the approved 3 per hour per email and 10 per hour per IP.
- **Found while building:**
  - Links made for one person at the same moment could deadlock without a lock on the person's row. A test now makes five at once.
  - Long company names wrapped the sign-in pages' main button with no room. The button now has room, and centres the text.
- **New table** `password_reset_tokens` (migration 0005). Recorded in COMPLIANCE.md.
- **Tests:** 1,667 unit and database tests and 88 browser tests pass. Typecheck, lint, formatting, knip and `drizzle-kit check` are clean. Twelve of thirteen deliberate breakages were caught; the thirteenth is a backstop check that can't fail on its own.

### T23: permissions guard (built, 2026-12-11)
- **The request:** "Yes, start T23".
- **Built as specified** (SPEC-identity §10, "T23: design and threat model" and "As built in T23"):
  - the whole permission matrix of app.md §5 in code, each permission with how far it reaches for each role (all, team or own), shared by the server and the menu
  - a sweep of every route with every role (ADM-1…3), and `noindex` on the API and the workspaces (ADM-2)
  - the menu shows each role only its pages; a page opened by its address says the role can't use it
  - another Owner resets a member's lost 2FA, after a question and a fresh code; the person is emailed and signed out everywhere
  - English, Swedish, German and Arabic
- **The owner's decision on the 2FA reset:** "only the company". An Owner resets only members whose account belongs to no other company. For anyone else, the page says ERP System support must do it.
- **The owner's statement about accounts:** "there is no member who will be in 2 different companies. each company, will have it is own members and these members accounts only belong to this company and can not belong to any other company".
  - This differs from the approved spec. SPEC-identity §2 (2026-11-29) has one account per person, with a membership in each company. T21 built it that way: inviting an email that already has an account adds that account to the second company.
  - Changing the model would change sign-up and invitations, which is a login change (GEN-2). **Not changed in T23; it waits for the owner's decision.** T23's reset is safe under either model.
- **Found while building:**
  - The guard's refusals didn't say who was refused. Every security event after the session check now has the user and company (LOG-1).
  - The confirm card's button stretched across the card, and its heading showed a focus box. Both are fixed; checked in English at desktop width and in Arabic at 375px.
- **The operator's manual 2FA reset** is written down in SPEC-identity, "As built in T23", until the operator console (T61).
- **No new table, dependency or rate limit.** The reset route needs the Owner's permission, 2FA and a fresh code.
- **Tests:** 1,759 unit and database tests and 92 browser tests pass. Typecheck, lint, formatting, knip and `drizzle-kit check` are clean. Sixteen of seventeen deliberate breakages were caught; the seventeenth is a lock that another lock already covers, kept for MariaDB's snapshot check.

### One company per account (decided and approved 2026-12-11)
- **The owner's decision:** "One company only". An account belongs to one company and can't belong to any other. This replaces SPEC-identity's assumption 1 ("One account per person, many memberships", approved 2026-11-29) and the answer to open question 2.
- **The proposal** is SPEC-identity §2, "T23a: one company per account":
  - a unique key on `memberships.user_id`, so the database refuses a second company
  - an invitation to an address that already has an account says so and can't be accepted; the inviting Owner learns nothing about other companies
  - joining with an existing account's password is removed
  - an address stays unique across ERP System, so someone in two companies uses two addresses
  - the seed's shared bookkeeper splits into one per company, and the password reset page and T23's reset follow the new model
- **Approval:** it changes sign-in and invitations, a GEN-2 login change, so the owner approved the details first: "Approve T23a" (2026-12-11). It's built as T23a, after T23 is merged and before T24.

### T23a: one company per account (built, 2026-12-11)
- **The request:** "Approve T23a". Built as approved (SPEC-identity §2, "T23a" and "As built in T23a").
- **What changed:**
  - MariaDB refuses a second membership for an account: a unique key on `memberships.user_id` (migration 0006).
  - An invitation to an address that already has an account says so, in four languages, and can't be accepted. The inviting Owner learns nothing about other companies.
  - Joining with an existing account's password is gone from the server and the invitation page.
  - The password reset page offers the person's one workspace. T23's "also opens another workspace" check and message are gone.
  - The seed gives each company its own bookkeeper.
- **Built on top of T23**, which is still uncommitted. The two can still be committed as separate pull requests.
- **Tests:** 1,757 unit and database tests and 92 browser tests pass. Static checks are clean, and all eight deliberate breakages were caught. The local database took migration 0006 with nothing to remove.

### T24: the security log's lock and its country data (decided 2026-12-11)
- **The request:** "Yes, start T24" (the security log, SPEC-identity §11).
- **The lock (LOG-4):** the approved spec had the app's database user unable to edit the log, through SQL grants, with a separate job user for the 90-day cleanup. Hostinger gives each database one user with full rights, so that can't work there.
  - **The owner's choice:** "Database triggers". The database refuses any edit, and any delete of an event younger than 90 days, whoever asks. The app does the cleanup itself.
- **The new-country alert:** Open question 5 chose DB-IP's free country database (2026-11-29). How it reaches the server was still open.
  - **The owner's choice:** "Commit a compact copy". Our own script shrinks DB-IP's CSV, and the result is committed and refreshed every three months. There's no new npm package, and the server never calls db-ip.com.
  - This approves downloading `dbip-country-lite-2026-12.csv.gz` (about 30 MB) from download.db-ip.com and its CC BY 4.0 terms: "IP Geolocation by DB-IP", with a link, wherever a country is used.
- **The design** is SPEC-identity §11, "T24: design and threat model". It's built in three parts: the stored log, the Owner's page, and the alerts.

### T24: the security log (built, 2026-12-11)
- **The request:** "Yes, start T24". Built as designed, in three parts (SPEC-identity §11, "T24: design" and "As built in T24"), with the owner's choices of "Database triggers" and "Commit a compact copy".
- **1. The stored log:** every security event is stored in `security_events` as well as the app log, with masked emails and allowlisted details. Database triggers refuse any edit, and any delete before 90 days; the app deletes older ones itself.
- **2. The Owner's page:** "Security log" in the account menu, Owners only. Newest first, 50 at a time, filtered by person, event and dates, in four languages.
- **3. The alerts (LOG-3):**
  - every active Owner, and the person concerned, hear when someone is invited as Owner (also when that invitation is resent), becomes or stops being an Owner, or an Owner's account is switched off or on
  - a person hears when 10 wrong codes at sign-in lock their 2FA
  - an Owner hears when they sign in on a new device or from a new country; their first device and country don't alert
  - the operator (`OPS_ALERT_EMAIL`, required in production) hears about 20 refused sign-ins from one IP in 5 minutes, or 10 server errors in 5 minutes, at most once an hour
- **Decided while building:**
  - Each person's emails go in the language they last signed in with, or joined in (`users.email_language`), because alerts are often caused by someone else.
  - `security_events.id` is a random UUID, like every other table's (TEN-1).
- **The country data:** DB-IP's December 2026 file (4.5 MB download, 711,243 ranges) became `data/dbip-country-lite.bin.gz` (2.2 MB). 28,418 lookups checked against the original all matched. Its credit goes on the legal pages too, added to T29.
- **No new dependency.** Migrations 0007 and 0008. New environment variable `OPS_ALERT_EMAIL`.
- **Before the next deploy:** `OPS_ALERT_EMAIL` must be set in hPanel, or the app won't start.
- **Tests:** 1,951 unit and database tests and 100 browser tests pass. Static checks are clean. Eleven of twelve deliberate breakages of the alerts were caught; the twelfth is a guard Better Auth's own behaviour makes unreachable today.

### Checkpoint C: security pass 1 (2026-12-11)
- **The request:** "Start Checkpoint C". The checkpoint asks for every AUTH, SES, ADM, RATE, LOG and TEN rule; app.md §10 says each pass runs every applicable rule, so all of them were checked against `main` at `ce9fbc2` (T18 to T24).
- **How:** each rule's Done when line was matched to the test that proves it, and the tests were run. Where a proof was missing, a test was written and then checked by breaking the code on purpose. The result is the first entry in security_Rules.md's Report.
- **Found:** no vulnerability. Five missing proofs, now written:
  - **AUTH-1:** SPEC-platform §5.2 lists the 16 public routes, and a test fails if the app's differ
  - **AUTH-5:** a timing test, so an unknown email can't answer faster than a wrong password (it would, if a Better Auth update stopped hashing for unknown emails)
  - **INP-1:** a sweep that every route's schemas refuse unknown fields. It found three write routes (2FA setup, new backup codes, resending an invitation) that ignored a body sent to them; they now refuse one with 422.
  - **INP-2:** a browser test typing script text into every text field, and lint rules banning raw HTML in the pages
  - **DB-6:** a test that every column is classified in COMPLIANCE.md
- **Also checked:** `pnpm audit` finds no known vulnerabilities; knip finds nothing unused; gitleaks finds no secrets in all 80 commits on every branch; GitHub's secret scanning and push protection are on.
- **Not yet, by design:** uploads, prices, backups, export and deletion come with later modules and passes. The live checks (HTTPS, headers, exposed files, debug mode) are pass 2, before the next deploy.
- **Before the next deploy:** set `OPS_ALERT_EMAIL` in hPanel, decide DB-1's production exception (Hostinger's one database user), and check that Hostinger allows the security log's triggers.
- **Tests:** 1,959 unit and database tests (with the coverage gate) and 101 browser tests pass. Typecheck, lint, formatting and knip are clean. Each new check failed against a deliberate breakage (7 breakages, all caught), and lint flagged a probe file with each of the 4 raw-HTML sinks.
- **Next:** the owner reviews Checkpoint C. Then Phase 3b, the public website (T24a).

### Checkpoint C: identity (approved)
- **Done:** the T17 spec and T18–T24, merged as PRs #13, #14, #23–#25 and #27–#31. Security pass 1 merged as #32.
- **What it covers:** company sign-up, tenant isolation, sign-in with 2FA and backup codes, invitations and roles, password reset, the permissions guard, one company per account, and the Owner's security log.
- **Security pass 1:** no vulnerability. Five missing proofs written, and three routes now refuse a body they ignored. The result is in security_Rules.md's Report.
- **Approved by the owner** ("Approve Checkpoint C"). app.md §5's identity criteria are ticked. Sign-up is public at `/signup` today; the website's header and hero that lead to it come in T24a–c.
- **Still open:** security pass 2 runs before the first deploy of these features. It needs `OPS_ALERT_EMAIL` in hPanel, DB-1's production exception, and a check that Hostinger allows the security log's triggers.
- **Next:** Phase 3b, the public website, starting with the T24a spec and design.

### T24a: the website's direction and spec (2026-12-14)
- **The request:** "Start T24a" (the public website at `/`, Phase 3b).
- **The owner's choices:**
  - **Figma:** "Skip Figma this time". The design is reviewed in a browser prototype instead.
  - **The actions:** "Also try a demo company". **Try the demo** joins **Log in** and **Create your company**.
  - **The look:** the rolled Impeccable directions were all rejected: "I do not like any of them, Make something else. maybe use the scrollcraft skills."
  - **Scroll-craft:** premium-minimal; one unbroken world; "3D scenes built in code, and free stock photos." The brief: "going into an office in a skyscraper."; "start with the functions/services we provide in the erp system, then everything else , and end with a recommendations to use it."; "that the one who made it knows what he is doing."
- **The direction:** a glass tower at blue hour. The visitor rides up the facade, walks the top-floor office past one screen per module, and reaches the window wall, where the country switch regrades the city (Stockholm City Hall or Berlin's TV tower) and rebuilds every screen. It ends in the corner office with the reasons and the three actions. Every fact on the page comes from the app's own code.
- **The prototype:** `scrollcraft/builds/website/`, which git ignores, at http://127.0.0.1:5180. three.js 0.187.0 (MIT) is installed only in that folder, not in the app. Checked at desktop and phone sizes, in the calm version, in Arabic and for Germany. Its production build runs under the app's CSP with no violations.
- **No stock photos:** the world is built in code, so nothing was downloaded.
- **The spec:** `spec/SPEC-website.md`, waiting for approval. Its open questions:
  1. the demo company: one per visitor (recommended), one shared read-only company, or none; and building it after `insights`
  2. marking unbuilt modules **Being built**, driven by app.md
  3. going live only with T29's legal pages
  4. a "Source code" link to the GitHub repository
  5. two dependencies for T24b: `three` (MIT) and `@axe-core/playwright` (MPL-2.0)
  6. the performance budgets
- **The demo is a login change (GEN-2):** option B needs an AUTH-4 exception (demo Owners skip 2FA), a new RATE-1 limit and a new public route. Its threat model is in the spec, §9.
- **Next:** the owner reviews the prototype and approves the spec, then T24b builds the website in the app.

### T24a: the website spec (approved, 2026-12-14)
- **The request:** "Approve it", for `spec/SPEC-website.md` with the recommended answers to its six open questions.
- **What that decides:**
  1. **The demo company:** one throw-away copy per visitor (option B), built as T24d in Phase 9, before the launch passes. The website shows **Try the demo** only from then on.
  2. **Unbuilt modules** are marked **Being built** on the website, checked against app.md §5 by a test.
  3. **Going live:** the website goes live only with T29's legal pages. T29 now also covers the service's own privacy, imprint and terms pages that the footer links to.
  4. **A "Source code" link** to the public GitHub repository in the footer.
  5. **Two dependencies for T24b:** `three` (MIT) and `@axe-core/playwright` (MPL-2.0).
  6. **The budgets:** largest contentful paint within 2.5 s on Slow 4G, layout shift at most 0.01, at most 40 KB before the first paint and 160 KB for the 3D world.
- **GEN-2, the demo company's login change:**
  - an AUTH-4 exception: a demo company's Owner signs in without 2FA. It's in security_Rules.md's Exceptions table, and applies from T24d.
  - a new RATE-1 limit: starting a demo, 3 per hour per IP and 50 demo companies at once
  - `POST /api/demo` joins SPEC-platform §5.2's public routes, and `companies.is_demo` joins COMPLIANCE.md, when T24d builds them (tests compare both lists with the code)
- **Updated:** tasks/todo.md (T24a done, T24b's details, T24d, T29), tasks/plan.md (Open question 7 answered), app.md (the website's criteria in §5, the demo moved out of Deferred, four new deferred ideas).
- **Next:** T24b, building the website in the app.

### T24b: the website, built into the app (2026-12-19)
- **The request:** "Start T24b". Built on `feat/t24b-website` from the approved prototype and SPEC-website §10. Asked midway, "are u making a new landing page? do not we already have one?": no, this is the T24a prototype (which git ignores and was never part of the app) rebuilt as the real page, with computed facts, tests, the CSP and four languages.
- **The owner's choice:** "Add @types/three (Recommended)", a development-only dependency (MIT) so the 3D world is type-checked. It joins `three` 0.187.0 and `@axe-core/playwright` 4.14.1, approved with the spec. `pnpm audit` finds no known vulnerabilities.
- **Changes from the spec and the prototype:**
  - **The footnote** reads "A portfolio project. The companies and people on the screens are fictional.", since there's no demo until T24d.
  - **The lift panel** names only the current floor in both versions; in the calm version every name overlapped the copy.
  - **The scrims** behind the copy: the hero's is deeper, since lit windows washed out its text (in the prototype too). The others are now an even panel with soft edges instead of an ellipse: the contrast test found text at its corners at 3.4:1 at three stops. Every stop now passes 4.5:1.
  - **`public/website-init.js`** sets the language, direction and world-or-calm before the first paint, as a file, because the CSP forbids inline scripts. A test checks it agrees with `params.ts`.
- **Found by the Slow 4G tests, and fixed:**
  - **No compression:** the server sent every file uncompressed, about four times the budgeted bytes. The build now writes Brotli and gzip copies (`scripts/precompress.ts`, Node's own zlib, no new dependency), and the server sends them to browsers that accept them. Only static files: API responses are never compressed, so BREACH doesn't apply (a test checks).
  - **Layout shift 0.024 when the fonts arrived:** the headline rewrapped by a line. Better fallback metrics can't prevent that for every width and language, and `font-display: optional` kept Arial for the whole visit even on ordinary 4G. So the text stays hidden until its fonts load, at most 3 seconds, and appears once. The fallbacks were also re-measured for each weight (Readex Pro's were 2.4% and 4.5% narrow at 500 and 600).
  - **The WebGL2 check** made a GPU context before the first paint, so it now runs just after it.
- **Measured:** headline painted in 1.18 to 1.47 s on Slow 4G with a 4× slower CPU (budget 2.5 s); layout shift 0.0000; 17.6 KB before the first paint (budget 40); the world 139.3 KB gzipped (budget 160).
- **The timing tests** run as their own Playwright project with one worker, a separate CI step (`pnpm test:performance`): beside the other browser tests they measured the contention instead.
- **Left for T24b:** Impeccable's finish review, a check on a real phone, and screenshots for the CV. The website goes live only with T29's legal pages.

### T24b: the finish review (2026-12-19)
- **The request:** "Finish review first", before the pull request. An Impeccable polish pass on the built page against the prototype and SPEC-website §3, §4 and §6, at desktop and phone sizes, in both versions and all four languages, then an independent finish reviewer. Material fixes only: the direction stays as approved.
- **Fixed:**
  - **The header over the ceiling lights:** its text measured 1.6 to 3.5:1 at some stops. A scrim now sits under the bar, and the contrast test measures the header, the lift panel and the footer as well as the copy.
  - **The mark:** bare lines read as a menu button. It's now the app's filled tile.
  - **Arabic, calm version:** the screens were drawn 600 to 900 px outside their frames. They now scale from the right.
  - **Calm version, the languages sign:** about 11 px tall (6 px on phones), because the copy's paragraph style reached the screens' text. It now applies to the copy only.
  - **Phones, the close:** the close's panel covered the footer, and in German and Arabic its first row of links couldn't be tapped. The close now stands clear of the footer, the footer sits above the copy, and short phones get a tighter close.
  - **Phones, the peak's facts:** values wrapped to 3 to 5 lines. The world gives values their own column; the calm version puts each label above its value.
  - **Calm version, the lift panel:** moving up to a short section left the previous floor marked. The current floor is now the last section past the middle of the view.
  - **The text selection and the scrollbar** follow the page's colours.
- **The owner's choices:**
  - **"Name in, Log in to menu (Recommended)":** phones show "ERP System", and Log in moves into the menu, now called **Menu** with a three-line icon, since it no longer holds only the language and country. SPEC-website §3.4 is updated. Up to 420 px the name stands without the tile, so English's "Create your company" keeps its margin; below 360 px, the tile alone.
  - **"Keep the labels (Recommended)":** the seven **Being built** labels stay. They drop off as each module ships. T29 comes before every module, so the first live version shows all seven.
- **Found while fitting the name:** between 761 and about 830 px (an iPad at 768, for one), the full header ran up to 29 px past the screen edge. The header now uses its menu up to 832 px.
- **Tests added:** footer links clear and tappable at the close (360 × 640, 390 × 844, 1440 × 900, four languages), the calm sign readable, the facts' line counts at 360 px, calm screens inside their frames in both directions, the calm lift panel's floor, and the header fitting from 360 to 1024 px in every language. Each failed on the code before its fix, at the sizes where the fault showed.
- **The reviewer's verdict:** "ship" for its fixes after the recapture. Its fourth point, the phone header, is closed by the owner's choice above.
- **Left for T24b:** a check on a real phone and screenshots for the CV. The website goes live only with T29's legal pages.

### T24c: the journey, end to end (2026-12-19)
- **The request:** "Start T24c". Built on `feat/t24c-journey`.
- **Built:** `e2e/journey.spec.ts`. Four steps run in order, each in a fresh browser, as each person's own device would be:
  1. A visitor on the website creates a company from the hero, follows the email link, sets up 2FA, reaches the dashboard and invites an Employee.
  2. The Employee joins from the email and sets up 2FA.
  3. The Owner comes back on a desktop: the website's **Log in**, the workspace, the workspace's sign-in page and the code.
  4. The Employee does the same on a phone, through the header's menu.
- **"Employee login"** is read both ways: the workspace's own sign-in page (SPEC-identity §7 names it that), and a real Employee using it, as app.md's criterion says.
- **Changes nothing else:** no app code, dependency, data or security rule. The people and the company are fictional and exist only in the test database.
- **Checked:** the full browser suite (141 tests) and the journey on SwiftShader, which is how CI draws. Each step uses at most 15 of the 100 requests a minute RATE-1 allows.
- **Left:** Checkpoint C2, the owner's review. T24b's check on a real phone and the CV screenshots are still open.

### Checkpoint C2: the public website (approved)
- **Done:** the T24a spec and design, the T24b website and the T24c journey, merged as PRs #39, #40 and #41.
- **What it covers:** the website at `/`, its 3D world and calm version, the four languages with Arabic mirrored, facts computed from the code, and the links into sign-up and sign-in, tested end to end.
- **The tests:** CI passed on `main` at `1e6c8b2`: the browser tests (axe-core, contrast, keyboard, reduced motion, no CSP violations) and the performance budgets (largest contentful paint, layout shift, sizes).
- **Approved by the owner** ("Approve Checkpoint C2"). app.md §5's T24b criteria are ticked, and SPEC-website §14's too. The demo company (T24d, Phase 9) stays open.
- **Still open:**
  - T24b's check on a real phone and the screenshots for the CV.
  - The footer's legal links lead to T29's pages. The website goes live only with them.
  - Security pass 2 runs before the first deploy.
- **Next:** Phase 4, starting with T25: the specs for notifications, company and privacy.

### T25: specs for company, notifications and privacy (2026-12-20)
- **The request:** "Start T25". Drafted on `docs/t25-specs`: `spec/SPEC-company.md`, `spec/SPEC-notifications.md` and `spec/SPEC-privacy.md`.
- **The owner's choices, asked before writing:**
  - **Legal pages:** "Service pages + staff notice (Recommended)". ERP System's own privacy notice, imprint and terms, plus a privacy notice each company shows its staff inside the app, in its country's language and English. No Impressum per company, since companies have no public page in V1.
  - **Contact details:** "Name and a site mailbox (Recommended)". The owner's name and a mailbox on the site's domain. No postal address.
  - **Deleting a company:** "Yes, export first (Recommended)". Owners can delete their company in V1, after the export step and a fresh 2FA code. T24d's demo cleanup reuses it.
- **What the specs propose:**
  - **company (T27):** the profile per country, with a GmbH's register details for Germany; ID numbers and bank details encrypted with a new `DATA_KEY`; bank changes only with a fresh 2FA code and an email to every Owner; a PNG or JPEG logo up to 1 MB, metadata removed, with no new dependency.
  - **notifications (T26):** a `notify()` service other modules call inside their transactions; labels resolved when shown, with an access check, so nobody sees what they can't open; repeats grouped; polling only while the tab is visible, on a route that doesn't keep the session alive (SES-2).
  - **privacy (T28–T30):**
    - every module declares its personal data, and a test fails the build if a table isn't declared
    - exports as a ZIP of JSON and CSV, built while downloading, with no new dependency and spreadsheet formulas defused
    - deletion of a person or the whole company, showing what's kept by law first
    - the legal pages
    - encrypted nightly backups kept 30 days, and the daily retention job, triggered by Hostinger's cron
- **For approval:**
  - **GEN-2 items:** company IDs and bank details as new sensitive data; the logo upload route; deleting accounts and companies; the token-protected job trigger; the new environment variables `DATA_KEY`, `BACKUP_KEY` and `JOBS_TOKEN`; the new rate limits.
  - **One exception:** DB-5 against LOG-4. A deleted person's security log entries stay until they're 90 days old.
- **Open questions, each with a recommendation:**
  1. company: lock the country at the first quote or invoice, drafts included (app.md says the first issued invoice).
  2. company: register details only for a GmbH or UG.
  3. notifications: add "<name> joined as <role>" from `identity` now, so the bell is useful before Phase 5.
  4. notifications: keep them 90 days.
  5. privacy: the job trigger is option A, an HTTP call from cron with a token, confirmed on the real plan in T30.
  6. privacy: a dated todo line after each quarterly restore test.
  7. privacy: legal pages in all four languages, with English applying if they differ.
- **Next:** the owner reviews the three specs. On approval: app.md's criteria and Deferred list, the Exceptions table, and T26 starts.

### T25: the three specs approved (2026-12-20)
- **Approved by the owner** ("Approve them"): SPEC-company, SPEC-notifications and SPEC-privacy, with the recommendations for all 7 open questions.
- **This approves the GEN-2 items:**
  - company ID numbers and bank details as new sensitive data, encrypted
  - the logo upload route
  - deleting accounts and companies
  - the token-protected job trigger, without a CSRF check
  - the environment variables `DATA_KEY`, `BACKUP_KEY` and `JOBS_TOKEN`
  - the new rate limits
- **The exception:** DB-5 against LOG-4, now in security_Rules.md's Exceptions table. A deleted person's security log entries stay until they're 90 days old. Review at security pass 4.
- **Decided with the recommendations:**
  - The country locks at the first quote or invoice, drafts included. app.md §2 changed to match.
  - Register details are asked for only for a GmbH or UG.
  - `identity` sends the first notification: "<name> joined as <role>".
  - Notifications are kept 90 days.
  - The daily job is triggered over HTTP by Hostinger's cron, confirmed on the real plan in T30.
  - A dated todo line follows each quarterly restore test.
  - The legal pages come in four languages, with English applying if they differ.
- **Changed in app.md:** the country table's legal pages row, the privacy, notifications and company criteria, and the Deferred list (SPEC-privacy §21).
- **todo.md:** T25 is done, and T26–T30 now match their specs, with what you set in hPanel before each deploy.
- **Next:** T26, notifications.

### T26: notifications built (2026-12-21)
- **Asked:** "continue", after T25's merge: T26 is next in the plan.
- **Built to SPEC-notifications:**
  - the `notifications` table (migration 0009), and `notify()` for other modules, inside their own transaction
  - grouped repeats, at most 500 per person, and deletion after 90 days
  - the four routes, with the count passive, so polling never keeps a session alive (SES-2)
  - labels resolved when shown, with an access check: an item someone can no longer open shows no name, params or actor
  - the bell in the top bar: the badge, the list under it (a sheet from the bottom on phones), mark one or all read, checks every minute while the tab is visible
  - identity's first event: "<name> joined as <role>", to the person who sent the invitation
- **Small changes along the way:**
  - `notify()` takes the transaction's company scope rather than a company ID, so the company always comes from the scope (TEN-1). SPEC-notifications §3 now shows it.
  - The 90-day deletion runs across every company, so `notifications/retention.ts` joins the short list of files allowed the raw database client (eslint.config.js). It only deletes expired rows. T30's retention job takes it over.
  - Zod's no-eval setting moved into `src/client/zod-setup.ts`, which `main.tsx` imports first. The bell loads a Zod schema with the app shell, before `main.tsx`'s own code ran, and the CSP reported Zod's eval probe.
  - The bell's live region has no `role="status"`, so it can't be confused with a page's own status message.
- **Found by the first axe-core check of the app's pages (WCAG 2.5.3, label in name):** the language button showed "EN" but was named only "Language". It's now "Language: EN", and the bell's name carries the badge's "99+" too.
- **Not ticked yet:** app.md's other notification events (tasks, comments, leave, overdue invoices). Each comes with its module.
- **Checks:** 2,314 unit and database tests and 145 browser tests pass, with lint, formatting, the type check and knip clean. The new browser tests run axe-core on the open list in English and Arabic at 1440 and 375 px.
- **Next:** commit and open a PR, on the owner's word.

### T27: the company profile built (2026-12-21)
- **Asked:** "Start T27", after T26's merge.
- **Built to SPEC-company:**
  - the `company_profiles` table (migration 0010), one row per company, with the country's fields
  - the Owner's page at `/c/<workspace>/settings/company`, from the account menu: Company (with the logo), Taxes, Bank details, Numbers and Country, each saved on its own
  - "Before you send an invoice" on top, listing what the law needs that's still empty, each a link to its field. The spec calls it "Ready to invoice"; the page says what it's for in plain words.
  - Organisationsnummer, F-skatt, Steuernummer, USt-IdNr. and the other local terms stay as the country writes them in every language, with a plain explanation in the page's language
  - ID numbers and bank details encrypted with `DATA_KEY` (AES-256-GCM, the company and column bound in, `v1:` first). A value copied to another company or field doesn't decrypt.
  - bank details and the country change only with a code from the last 5 minutes. A bank change emails every Owner, naming the fields but never the numbers.
  - the logo: PNG or JPEG up to 1 MB and 16–4,096 px, read chunk by chunk, keeping only what draws the image (so EXIF, GPS, XMP and comments go), stored under a random name, 20 uploads an hour per company
  - the country locks at the first quote or invoice, drafts included, and each number pattern at the first issued document of its kind. Until `sales` exists (T43), a stand-in says there are none.
  - `jurisdiction` gained postal codes, a Plusgiro check digit, the number format defaults and the German states' names. SPEC-jurisdiction §5 shows them.
- **Decided along the way:**
  - The field encryption lives in `src/server/security/field-crypto.ts`, beside the other security code, rather than in the company module (SPEC-company §15 now says so), because later modules will encrypt fields too.
  - `DATA_KEY` works like `COOKIE_SECRET`: required everywhere but the tests. `pnpm setup:local` adds it to `.env` if it's missing.
  - `identity` hands the company module a narrow handle on the company's own row (its name and country, locked while saving), and a general "email every Owner" alert. Nothing else in `identity` is reachable.
  - `company_profiles` has its own UUID key plus a unique `company_id`, like every other company table, so the tenancy sweep covers it.
- **Your step before the deploy that brings T27:** set `DATA_KEY` in hPanel (32 random bytes, base64). The site won't start without it. Keep a copy in your password manager: without it the saved ID numbers and bank details can't be read.
- **Checks:** 2,488 unit and database tests and 149 browser tests pass, with lint, formatting, the type check, knip and the bundle secrets check clean.
  - The new browser tests: a Swedish Owner in English at 1440 px and a German Owner in Arabic at 375 px (and 360) fill the page until nothing's missing, bank details ask for a code, the logo goes up and comes off, the country moves, and a Manager has no page. axe-core passes on each.
  - INP-5's Done when, through the upload route: a 6 MB file, an `.exe` and a PDF sent as PNG, and an SVG are refused, and a JPEG comes back without its GPS position.
  - Found while checking the page: focus was lost after removing the logo (it now returns to the upload button), and fields in one row didn't line up.
- **Not ticked yet:** the details on quotes and invoices, which comes with T43 and T44.
- **Next:** commit and open a PR, on your word.

### T28: export and deletion built (2026-12-21)
- **Asked:** "Start T28", after T27's merge.
- **Built to SPEC-privacy §4–§7:**
  - the registry: `identity`, `notifications` and `company` each register a handler, and a test fails for any table that belongs to no handler, or to two
  - the export: a ZIP built while it downloads, with Node's own `zlib` and no new dependency. README.txt in the Owner's language and English, manifest.json with each file's SHA-256, JSON and CSV per module (a byte-order mark, RFC 4180, formulas defused), and the logo. No hash, key, code or token, and nothing of another company.
  - a member's export from their menu on the members page, and the whole company's from its company details. Each needs a fresh code and is logged, and a whole-company export emails every Owner. 10 an hour per company.
  - deleting a member at `/c/<workspace>/settings/members/<id>/delete`: what's deleted, anonymised and kept (and until when, and why) first, then their export, then their email typed and a fresh code. One transaction for every module. They're signed out everywhere, their email is free again, and the members page says "<name> was deleted" once. Not yourself. 20 an hour per company.
  - deleting the company, last in its company details: the export, the tick, the workspace address and a fresh code. Every member is emailed first, every row and the uploads folder go, the address is reserved for 90 days, and the Owner lands on `/login` with "Your company was deleted."
  - the `retired_workspaces` table (migration 0011): sign-up says a reserved address is taken, and refuses it again when the email link is followed
- **Decided along the way:**
  - **`invitations.invited_by` can now be empty** (also migration 0011, not in the spec until now). Deleting an Owner who had invited anyone would otherwise fail on the foreign key. The invitation stays and still works, "from someone no longer at <company>". SPEC-privacy §12 now says so.
  - Notifications about something a deleted person did point to the nil UUID, which no account has, so the bell's existing "A former member" shows. No schema change.
  - A handler gets a context rather than the transaction: the transaction's company scope, and `afterCommit` for files. `expire` comes with T30 and `noticeSections` with T29. Each outcome says how many rows it covers, and tables with none aren't listed. SPEC-privacy §4 now shows it.
  - `identity`'s handler lives in `identity` (`personal-data.ts`), the only module allowed the tables without `company_id`. It runs first in an export and last in a deletion.
  - Also deleted with a person, as they hold nothing anyone else needs: a sign-in waiting for its 2FA code, a sign-up started with their email, and the failed sign-in counter for their email.
  - The export is a POST, because it needs a fresh code and the CSRF token (SES-3). The page fetches the ZIP and saves it under the server's name. The answer says `inline`, not `attachment`: the browser tests showed a browser taking an `attachment` answer over as its own download, leaving the page an empty 204.
  - The export is logged, and the Owners emailed, before the first byte goes out: a download stopped halfway has still handed data over.
  - A member's export is named by the first 8 characters of their ID, never their name, and dated in the company's own time zone.
  - When two Owners delete at the same moment, the company row is locked, and the second is told it's gone (404).
  - The company deletion's note on records the law says to keep names no country's periods, since those belong to `jurisdiction`.
  - Counts on the deletion page are small number badges rather than sentences, so no language needs plural forms (Arabic has six).
- **The exception now in effect:** DB-5 against LOG-4 (approved 2026-12-20). A deleted person's security log entries stay until they're 90 days old; a test proves they're kept and unchanged.
- **Found while checking:** the database tests and the browser tests share the test database, so running both at once breaks the browser tests. Run them one after the other.
- **Not ticked yet:** exporting and deleting a customer, which come with `customers` (T32), so app.md's two criteria that name customers stay open.
- **Checks:** 2,537 unit and database tests and 152 browser tests pass, with lint, formatting, the type check, knip and the bundle secrets check clean.
  - The new API tests cover §14's threat model and §16's list: every table has one handler, both exports' contents, the fresh code, the Owners' email, the 11th export (429), what each role may do, deletion against real rows in every table, one transaction (a failing handler leaves every table as it was, files included), not yourself, signed out, the email free again, the company gone with its folder, the members emailed, the address reserved and another company untouched. A full export of a company of 44 people with 400 notifications and a logo takes well under 5 seconds.
  - Breaking the code on purpose (no fresh code for an export, `@` not defused, the failed sign-in counter left behind) fails the tests each time.
  - The new browser tests: an Owner exports an employee and opens the ZIP's list, reads what's kept and deletes them; a Swedish Owner exports the company and deletes it, landing on sign-in; the pages fit a phone in Arabic. axe-core passes on each, with no CSP violation.
- **Next:** commit and open a PR, on your word.

### T29: the legal pages and the staff privacy notice built (2026-12-21)
- **Asked:** "Start T29", after T28's merge. Answers along the way: the name on the pages is Mohamad Hama; the mailbox is a setting in hPanel; the data centre is in Europe, so the pages say the data stays in the EU.
- **Built to SPEC-privacy §8:**
  - ERP System's own pages at `/legal/privacy`, `/legal/imprint` and `/legal/terms`: plain pages built with the website, with its header, footer, styles and language menu, in four languages with Arabic mirrored, each with the date it last changed. The privacy page credits DB-IP and names IMY.
  - each company's staff privacy notice at `/c/<workspace>/privacy`, in the account menu for every member: Swedish and English, or German and English, filled from the company details (name, address, privacy contact; never an ID number). Arabic speakers read it in English first.
  - the same notice from an invitation link, before joining. It takes the card's place, and going back keeps what was typed.
  - Owners see "ERP System wrote this from your company's details. Check it fits how your company works.", and what the company details don't give the notice yet.
  - `jurisdiction` gained IMY and the 16 German states' data protection authorities, each with its address, website and a source checked today, and lost the German Impressum entry.
- **Decided along the way:**
  - **`CONTACT_EMAIL`** holds the mailbox, required in production. The server fills it into each page at startup and keeps the pages in memory, compressed; the built files are never served as they are.
  - The website's base styles moved to `website/base.css` so the legal pages share them, and `formatDay` moved to `src/client/lib/dates.ts`, fixing its range check on the way.
  - German titles carry soft hyphens, since a browser without a German hyphenation dictionary broke "Datenschutzerklärung" mid-word on a 320 px phone.
  - The notice is the account's own page, in the sign-in pages' frame like "Two-step sign-in", rather than a sidebar module.
  - The server sends the facts; the words live in the browser, one typed file per language, loaded only with the notice.
  - Without a privacy contact the notice says to ask an Owner. A German company without its federal state gets the official list of authorities instead.
  - "The company's details" differs by country: only a German GmbH or UG names managing directors (§ 35a GmbHG).
  - The invitation link's notice shares the lookup's counter, 10 per 15 minutes per IP for both routes together (SPEC-privacy §13). A test proves it against the database store production uses; the test app's in-memory store counts per route.
- **Your step before the deploy that brings T29:** create the mailbox in hPanel and set `CONTACT_EMAIL` to it. The site won't start without it.
- **Checks:** 2,780 unit and database tests and 170 browser tests pass, with lint, formatting, the type check, knip, the bundle secrets check and the website budget clean.
  - The new API tests: every member gets their company's notice with no ID numbers, the German state's authority or none, the invitation link's notice, a dead link's 410 logged without the token, the shared limit, and the tenancy sweep and role checks over both routes.
  - Breaking the code on purpose (the notice's own counter, a section claimed twice, the opening language) fails the tests each time.
  - The new browser tests: a Swedish employee reads the notice in Swedish then English; a German Owner sees the note, reads it in German, and gets the NRW authority once the state is set; Arabic at 320 px; reading it from an invitation link. The legal pages in four languages, at 320 and 1280 px. axe-core passes on each, with no CSP violation.
- **Not ticked yet:** app.md's other privacy criteria (customers' export and deletion with T32, backups and retention with T30).
- **Next:** commit and open a PR, on your word.

### T30: backups, the daily job and retention built (2026-12-21)
- **Asked:** "Start T30", after T29's merge. You also approved a temporary cron job on Hostinger to test the trigger ("Yes, add then remove").
- **The trigger test on the real plan: option A works.** Hostinger's cron can POST to the site over HTTPS with an `Authorization` header, its curl can read that header from a file, and the server runs on UTC. Cron mangles `%`, and a command holds at most 255 characters. All three test jobs were deleted afterwards, and the cron list is empty again.
- **Built to SPEC-privacy §9 to §11:**
  - `POST /api/jobs/daily`, opened only by `JOBS_TOKEN`. It backs up first, then runs the retention steps, and records the run in `job_runs` (migration 0012).
  - the nightly backup: every table in one snapshot, compressed and encrypted with `BACKUP_KEY`, and a hard-linked copy of the uploads. Both are kept for 30 days.
  - `pnpm db:restore <file>`, which loads a backup into an empty database
  - 13 retention steps, which replace the timers the app ran itself
  - an email to `OPS_ALERT_EMAIL` when a step fails or a night was missed
- **Decided along the way:**
  - **The dump is JSON lines, not SQL.** The restore never runs SQL out of a file (INP-3).
  - **Sessions and other short-lived sign-in data aren't backed up.** After a restore, everyone signs in again.
  - **The restore checks the whole file before it connects,** and refuses a database that holds any row.
  - **A route access kind of its own, `job`:** no session and no cookie, so no CSRF token. Without its token it answers 404 and logs `job_trigger_refused`, which has a label in all four languages.
  - **One run at a time,** through a database lock.
  - **Deleting records when the law's retention period ends (`expire`) waits for T43.** No module holds such records yet.
  - `src/server/jobs/` joins the short list of code allowed the raw database client (eslint.config.js), because a backup reads every table.
- **The legal pages changed with it.** The privacy notice, the terms and the staff notice now say that a copy of deleted data stays in ERP System's encrypted backups for up to 30 days. The staff notice's German line on invitations also had a mistake, now fixed.
- **Found while checking:**
  - **The retention steps clashed with people using the app.** The browser tests run the job alongside everything else, and in some runs a step failed. Deleting old rows by date also locked live ones, in all 11 database steps. They now delete by primary key and retry on a clash, and a test holds a live row in every table while its step runs.
  - **A failed step's code said only `Error`,** because Drizzle wraps the database's error. It now gives the database's own code.
  - The restore's test passed even without the check of the whole file up front, since the rollback hid the difference. A new test proves the check runs first.
- **To know:** restoring an older backup brings back people and companies deleted after it was made, so those deletions have to be repeated (SPEC-privacy §9).
- **Your steps:** before the deploy that brings T30, set `BACKUP_KEY` and `JOBS_TOKEN` in hPanel, and keep `BACKUP_KEY` in your password manager. After it, add the header file and the cron job (SPEC-privacy §11).
- **Not ticked yet:** app.md's backup criterion, until a real nightly backup from Hostinger has been restored (DB-4). That needs the first deploy.
- **Checks:** 2,851 unit and database tests and 171 browser tests pass, with lint, formatting, the type check, knip, the bundle secrets check and the website budget clean.
  - Breaking the code on purpose fails the tests each time: a token check that accepts anything, no CSRF exemption, no lock, stopping at the first failed step, sessions in the backup, no check before restoring, and two wrong cutoffs.
  - The browser suite ran five times in a row without a failure after the lock fix. Two of the five runs before it had failed.
  - `pnpm db:restore` was run by hand on the test database: it restored a backup, then refused a database with data, and the wrong key.
- **Next:** commit and open a PR, on your word.

### Checkpoint D: privacy, notifications and company (approved 2026-12-21)
- **Asked:** "Start Checkpoint D", after T30's merge (PR #48).
- **What it covers:** the T25 specs and T26 to T30, merged as PRs #43 to #48: the bell, the company page, export and deletion, the legal pages and staff notice, and the nightly job with backups and retention.
- **How it was checked:** each security rule and threat-model row phase 4 touches was matched to the test that proves it. The five main screens were then walked through in the running app, in four languages, at 1440 and 375 px, light and dark.
- **Found: no vulnerability, and one missing proof.** SPEC-company §12 says script text in the name or address shows as plain text, but no test typed any into the company page. A new browser test does, in all nine free-text fields, and follows them to the staff notice and the export and delete sections. It also checks a member's name on the page that deletes them (INP-2).
- **Two layout fixes from the walkthrough:**
  - The privacy contact field takes the full width, as the IBAN does. It cut off an ordinary email address at 1440 px.
  - The notification list is 400 px wide instead of 380, so the German "Alle als gelesen markieren" stays on one line. The bell's test had the old width; it now has the new one, and checks the line. On a phone the button still takes two lines in German.
- **Also checked:** `pnpm audit --prod` finds no known vulnerabilities, GitHub has no open dependency alerts, and gitleaks finds no secrets in the 114 commits it scanned.
- **Tests:** 2,851 unit and database tests, 172 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, the bundle secrets check and the website budget clean. The new checks fail when the staff notice prints its address as HTML, and when the list goes back to 380 px.
- **Still open, by design:** what waits for later modules (tasks/todo.md, Checkpoint D), and what waits for the first deploy: security pass 2, the nightly job on Hostinger and the first restore test (DB-4).
- **Approved by the owner** ("Approve Checkpoint D"). The approval covers phase 4 as built, not a deploy: the owner still decides when the first one happens.
- **Next:** T31, the specs for customers and staff, which the owner approves before anything is built.

### T31: the specs for customers and staff (written 2026-12-22, waiting for the owner's approval)
- **Asked:** "Start T31", after Checkpoint D's merge (PR #49).
- **Written:** [SPEC-customers](spec/SPEC-customers.md) (T32, T33) and [SPEC-staff](spec/SPEC-staff.md) (T34 to T36). No code yet.
- **Nothing is decided until the owner approves.** Each spec ends with its open questions, a recommendation for each, and what would change in app.md.
- **Where the recommendations differ from app.md:**
  - **Sick leave has no reason field.** app.md planned an encrypted one. Neither country's law asks an employee to tell their employer what the illness is, and IMY says employers normally don't need diagnoses.
  - **Sick leave is reported, not approved.** app.md has every type waiting for approval.
  - **Colleagues see "Absent" for every type of leave.** If only sick leave said "Absent", the word itself would mean "ill".
- **The other open questions:**
  - customers: who changes and deletes notes, VAT IDs from the whole EU, and hiding the VAT ID from Employees
  - staff: who edits profiles, carried-over days entered by hand, and keeping leave for two years
- **GEN-2 items the approval would cover:** customers' contact details and VAT IDs, employment data, sick leave (health data under GDPR, though not PHI under HIPAA), and a new right for Owners to manage profiles.
- **Found while writing:** SPEC-jurisdiction lets a German company switch on holidays that apply only in some towns, but no page does it yet. T36 adds it to the company page, because the leave count depends on it.
- **Sources:** the Swedish and German laws, IMY, the BAG, the European Commission's VAT ID table and the HIPAA definition, each read or searched on 2026-12-22 and linked in the specs.
- **Next:** the owner approves or asks for changes. Then app.md is updated and T32 can start.

### T31: both specs approved (2026-12-22)
- **Approved by the owner** ("Approve both"): SPEC-customers and SPEC-staff, with the recommendations for all 9 open questions.
- **This approves the GEN-2 items:**
  - customers' contact details, notes and VAT IDs as new personal data, with the VAT ID encrypted
  - employment data: phone, position, start date, leave days and manager
  - sick leave, which is health data: only that someone is off sick and when. The type of leave is encrypted; the dates aren't, because the overlap check and the calendar need them (SPEC-staff §9)
  - `staff:manage`, a new right for Owners
- **Decided with the recommendations:**
  - Authors change and delete their own notes. Owners and Managers can delete anyone's.
  - VAT IDs from every EU country are accepted, checking the format only. Employees don't see them.
  - Sick leave has no reason, and is recorded at once instead of approved.
  - Colleagues see "Absent" for every type of leave.
  - Only Owners edit profiles, and each person their own phone number.
  - An Owner enters carried-over days once a year.
  - Leave is kept for two years after its leave year, the same for every type.
- **Changed in app.md:** the sick-leave line in §3, the customers and staff criteria and two rows of the permission matrix in §5, and the Deferred list in §13.
- **todo.md:** T31 is done, and T32 to T36 now match their specs.
- **Next:** commit and open a PR, on your word. Then T32, customers.

### T32: customers (built 2026-12-22)
- **Asked:** "Start T32", after the specs were merged (PR #50).
- **Built, as SPEC-customers §3 to §5 and §7 say:** the list with search, filters, sorting and archive; a customer's page; one form for adding and editing; VAT IDs from every EU country, encrypted and tied to their row; and one customer's export and deletion.
- **Decided while building, within the spec:**
  - The search text also stays in the browser's own history, so going back finds the same search. It's still never in a web address.
  - `customer_tags` has one more column, `tag_key`, which makes "VIP" and "vip" one tag.
  - The app now starts React Router's data router, which is what lets a form ask before it's left with unsaved changes. The routes didn't change.
  - Deleting a member and deleting a customer share one page flow.
- **Found and fixed:**
  - **Two people adding customers with tags at the same moment could get an error.** Saving first deleted "all their tags", and with none to delete the database locked an empty stretch of the index: a deadlock. It now writes only the tags that differ, and a test sends 30 at once.
  - **Deleting a member could fail if anyone signed in at the same moment,** in any company (since T28). Nothing was half-deleted, but the Owner saw an error. The database refuses a deletion that meets a row changed since it began; it now runs again from the start, and a test causes exactly that.
  - **Red error text was too dark to read in dark mode,** on every form since T18. It now uses the readable red, and a test keeps it that way.
- **Speed (p95, 10,000 customers in each of two companies):** 21 to 45 ms for the list, searches and the tag filter, and 92 ms for the tags. The limit is 300 ms.
- **No new packages, and no GEN-2 item beyond the ones approved with the spec.**
- **Tests:** 3,158 unit and database tests, 181 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities. Breaking five rules on purpose, one at a time (who sees the VAT ID, the conflict check, archived customers, the VAT ID's tie to its row, the search's wildcards), made a test fail every time. Two older tests got sturdier: one clicked faster than the Customers page now loads, and the backup file's tests had too short a time limit for a busy computer.
- **Next:** commit and open a PR, on your word. Then T33, customer notes.

### T33: customer notes (built 2026-12-22)
- **Asked:** "Start T33", after T32 was merged (PR #51).
- **Built, as SPEC-customers §6 says:** notes on a customer's page, with their author and time, newest first and 20 at a time. Everyone writes. Authors change and delete their own, and Owners and Managers can delete anyone's.
- **Decided while building, within the spec:**
  - **An archived customer's notes can only be read.** Deleting one waits for the restore too, not only adding and changing.
  - The field never cuts a long text off. It says how long the text is.
  - Leaving the page with a half-written note asks first.
  - Saving the same text again doesn't mark a note as edited.
- **Privacy:**
  - A customer's export has the notes about them, without who wrote them. A member's export has only the times of the notes they wrote. The company's has everything.
  - Deleting a member empties the author. The note then shows "A former member".
  - The staff privacy notice says that notes carry a name and a time.
- **Found and fixed:** saving a customer while someone else deleted them answered with an error (since T32). It now says they're gone. A test forces that clash every time, for notes too.
- **Tidied:** notes, notifications and the security log now share one "older ones" cursor (`src/shared/cursor.ts`).
- **Speed (p95, a customer with 5,000 notes):** 4 ms for the newest 20, and the same for 20 from the middle. The limit is 300 ms.
- **No new packages, and no GEN-2 item beyond the ones approved with the spec.**
- **Tests:** 3,213 unit and database tests, 184 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities. Breaking six rules on purpose (who may change a note, who may delete one, archived customers, a note's tie to its customer, the question before leaving, the focus after loading older notes) made a test fail every time.
- **Next:** commit and open a PR, on your word. Then T34, employee profiles.

### T34: employee profiles (built 2026-12-22)
- **Asked:** "Start T34", after T33 was merged (PR #52).
- **Built, as SPEC-staff §3 says:** the Staff page. Owners see everyone, Managers their team and themselves, and Employees their own work details. Owners fill in the position, manager, start date, leave days and phone. Everyone changes their own phone number, and nothing else.
- **Decided while building, within the spec:**
  - The form is a page of its own, and offers only the people who can be that person's manager.
  - The country's minimum leave is stored as "the minimum", so it follows the law and the company's country.
  - The security log names the fields an Owner changed, never their values.
  - After a manager is deleted, their team's profiles say "Needs a manager". The spec had said "A former member".
  - The People and Leave tabs come with T35, when there is something to switch to.
- **Privacy:**
  - A person's own export has their profile and how many people they manage, not who.
  - Deleting a person deletes their profile. Nightly backups include the new table.
  - The staff privacy notice has a new section, "Your work details", in Swedish, German and English.
- **No new packages, and no GEN-2 item beyond the ones approved with the spec** (employment data and `staff:manage`).
- **Speed (p95):** 16 ms for the list with 300 people. The limit is 300 ms.
- **Tests:** 3,327 unit and database tests, 190 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities. Every design, in light and dark, passes the accessibility check. Breaking ten rules on purpose made a test fail nine times. The tenth, emptying the manager's link when they're deleted, the database does by itself too.
- **Fixed in the tests:** the backup restore test took 5 seconds, its whole time limit, because it rebuilds the database from every migration. It has its own limit now.
- **Next:** commit and open a PR, on your word. Then T35, leave requests.

### T35: leave requests (built 2026-12-22)
- **Asked:** "Start T35", after T34 was merged (PR #53).
- **Built, as SPEC-staff §4 to §6 and §8 to §11 say:**
  - Everyone asks for vacation, special or unpaid leave, with half days, and reports sick. The form counts the working days and names the public holidays it leaves out.
  - Managers decide for their team and Owners for everyone. A rejection can have a note. An Owner's own leave is approved at once.
  - The bell tells both sides, with the same words for every type of leave.
  - The Staff page now has its two tabs, People and Leave. What waits for you comes first.
- **Decided while building, within the spec:**
  - **Sick leave shows as "Recorded",** not "Approved", since nobody approves an illness. It's in whole days.
  - **Leave can't start before the oldest leave year the app still keeps.** The daily job would delete it the next night.
  - Leave that falls only on weekends and holidays is refused.
  - An approver sees who else is away: approved leave of the people they decide for, by name and dates, never the type.
  - If someone else changed the leave meanwhile, the page says so and shows how it is now.
- **Left for T36, with the balance:** the days left, the warning when there aren't enough, and the balance after approval.
- **Privacy:**
  - The type, the comment and the note are encrypted. The days aren't, because the overlap check and the calendar need them.
  - **Someone ill during a vacation shows as one absence,** so two entries can't give it away.
  - A page's address, its title and the browser's history never say "sick".
  - A person's export has their leave, and deleting them deletes it. The daily job deletes leave two years after its leave year.
  - The staff privacy notice has a new section, "Your leave". The impact assessment (GDPR Art. 35) is in COMPLIANCE.md, section 6. What's left is a low risk, with one point accepted: whoever steals the database can read the days.
- **No new packages, and no GEN-2 item beyond the ones approved with the spec** (sick leave as health data).
- **Found and fixed while building:**
  - A year typed with five digits, such as 20270, would have made the form count through 18,000 years of holidays.
  - Going back to a later page of the leave list could jump to the last page of the list before it.
  - After moving the last day of sick leave, the focus went to the button instead of the message.
- **Speed (p95, 300 people with 12,000 requests in each of two companies):** 78 ms for everyone's leave, 15 ms for what's waiting, 21 ms for one request and 10 ms for sending one. The limit is 300 ms.
- **Tests:** 3,567 unit and database tests, 196 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities. The new pages pass the accessibility check in five looks: one for each design, covering light and dark, all four languages, desktop and phone between them. Breaking twelve rules on purpose made a test fail ten times. One of the other two showed a missing test, now added: leave that's still waiting doesn't count as "away". The last, deciding one's own leave, is also ruled out by the roles.
- **Next:** commit and open a PR, on your word. Then T36, the leave balance.

### T36: the leave balance (built 2026-12-22)
- **Asked:** "Start T36", after T35 was merged (PR #54).
- **Built, as SPEC-staff §7 says:**
  - Everyone sees their vacation days for a leave year as one line of sums, such as "25 for the year + 3 added − 9 approved = 19 left", with what waits for an answer below it. Managers see their team's and Owners everyone's.
  - The leave form and a request that waits say what the days leave of each leave year, and warn when that's more than there is.
  - An Owner adds days to someone's leave year or takes them off, such as saved ones. The page shows what the year before left and the country's rule with its source.
  - The first year follows the law: 5 days in Sweden after 31 August, and a twelfth for each full month in Germany from 1 July.
  - A German company chooses its town-only holidays on the company page, in Bayern, Sachsen and Thüringen.
- **Sources read in full:** the BAG's ruling 9 AZR 179/15, which the spec had cited from a search summary. It says what the spec says: a job that starts on 1 July doesn't give the full year.
- **Decided while building, within the spec:**
  - Going below zero is a warning, not a refusal. The manager or Owner decides.
  - Two Owners can't add the same days twice: a save names the number it started from.
  - Changing someone's leave days a year changes past years too, since the app keeps no history of the number. An Owner puts a past year right with its adjustment.
  - "Left from last year" goes by the leave recorded in the app.
  - After a move to the other country, the old country's adjustments aren't counted.
- **Privacy:**
  - A balance that goes up can show that someone was ill on vacation, so only the person, their manager and the Owners see it. The list of people has no balances.
  - A person's and the company's export have the days added or taken off, and deleting a person deletes them. The staff privacy notice mentions them, and COMPLIANCE.md classifies the new columns.
  - The security log says that an Owner changed someone's days, never the number.
- **No new packages, and no GEN-2 item beyond the ones approved with the spec.**
- **Found and fixed while building:**
  - If an Owner chose another leave year while a save was still on its way, the page jumped back to the first one.
  - An error that came after pressing Escape showed up the next time the form opened. The phone number's form had this since T34.
- **Speed (p95, 40 requests for the person and 12,000 more in the company):** 6 ms for someone's page with the balance, 5 ms for the leave form, 19 ms for a request and 9 ms for saving an adjustment. The limit is 300 ms.
- **Tests:** 3,705 unit and database tests, 201 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities. The person page was looked at in all five designs, light and dark, and the new pages in all four languages and at phone width. Breaking sixteen rules on purpose made a test fail fifteen times. The sixteenth showed a missing test, now added: a balance never counts someone else's leave.
- **For a local copy:** `pnpm db:migrate` adds the new table and column, and `pnpm db:seed` some saved days.
- **Next:** commit and open a PR, on your word. Then Checkpoint E, where customers and staff are reviewed together.

### Checkpoint E: customers and staff (approved 2026-12-23)
- **Asked:** "Start Checkpoint E", after T36's merge (PR #55).
- **What it covers:** the T31 specs and T32 to T36, merged as PRs #50 to #55: customers with their notes, employee profiles, leave and sick leave, and the leave balance.
- **How it was checked:** each security rule and threat-model row phase 5 touches was matched to the test that proves it, and the server code of both modules was read again as a whole. Eleven pages were then walked through in the running app, in four languages, at 1440 and 375 px, light and dark. None had an accessibility violation, cut-off text or a console error.
- **Found: no vulnerability, one bug between two modules, and one missing proof.**
  - **When a company moved to the other country, its recorded leave kept the old country's deletion day.** The leave years end on different days, so leave could be deleted up to 9 months too early, or kept up to 9 months longer than the staff notice says. The day now moves with the country, in the same transaction, and a test covers both directions and that another company's leave stays as it is.
  - SPEC-staff §14 says days added to someone's leave while they're being deleted leave nothing behind, but no test did that. One does now.
- **CI on `main` was red after T36's merge** (1 of 3,705 tests), though the same code had passed on the PR. The app was right and the test wasn't: it took "the newest" security log entry, and entries of the same moment have no fixed order. That test and two like it now compare the log before and after.
- **Another test was wrong between midnight and 1 or 2 in the morning:** it expected an export's file name to have the UTC date. The app uses the company's own date.
- **Texts corrected, in all four languages where they were wrong:**
  - The page that deletes a customer now says their notes go too, and lists the VAT ID.
  - In Swedish and German, its export button no longer calls a company "the person".
  - The page that changes the country now says that leave days added or taken off have to be entered again.
- **Also checked:** `pnpm audit --prod` finds no known vulnerabilities, GitHub has no open dependency or secret alerts, and gitleaks finds no secrets in the 129 commits it scanned.
- **No new packages, no database change and no GEN-2 item.**
- **Tests:** 3,707 unit and database tests, 201 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. The new tests fail when the country's leave year is swapped, and when both protections against a deletion at the same moment are taken away (either one alone is enough).
- **Still open, by design:** what waits for later modules (tasks/todo.md, Checkpoint E), and what waits for the first deploy: security pass 2, the nightly job on Hostinger and the first restore test (DB-4).
- **Approved by the owner** ("Approve Checkpoint E"). The approval covers phase 5 as built, not a deploy: the owner still decides when the first one happens.
- **Next:** commit and open a PR, on your word. After that T37, the specs for tasks and sales, which the owner approves before anything is built.

### T37: the specs for tasks and sales (written 2026-12-23, waiting for the owner's approval)
- **Asked:** "Start T37", after Checkpoint E's merge (PR #56).
- **Written:** [SPEC-tasks](spec/SPEC-tasks.md) (T38 to T41) and [SPEC-sales](spec/SPEC-sales.md) (T42 to T45). No code yet, and nothing was installed.
- **Nothing is decided until the owner approves.** Each spec ends with its open questions, a recommendation for each, and what would change in app.md.
- **The open questions for tasks:** what Employees can change, who creates projects, an order of one's own on the board, and what happens to projects when their customer is deleted.
- **The open questions for sales:** German e-invoices now or after V1, sending documents by email, customers in another country, cancelling a paid invoice, and how long documents are kept.
- **The PDF library:** PDFKit 0.21.0 (MIT). Its documentation and source say it makes PDF/A-3 and attaches files, which ZUGFeRD needs. It hasn't been run yet, because that needs a download. T44 starts by checking a file with veraPDF.
- **The board's library:** `@dnd-kit/core` 6.3.1 (MIT). The newer `@dnd-kit/react` adds a style tag that our CSP blocks.
- **What the approval would cover (GEN-2 and new packages):**
  - tasks: who has which task and what they commented, and the right `projects:manage` for Owners and Managers
  - sales: copies of ID numbers and bank details, the buyer's name and address, and stored PDFs, with the ID numbers, bank details and PDFs encrypted
  - `@dnd-kit/core`, `pdfkit` and `@types/pdfkit`, two Noto Sans font files (OFL 1.1), and veraPDF as a checker
- **Found while writing:**
  - VAT rates go by the day of supply. SPEC-jurisdiction says the invoice date. The code takes any date, so nothing built is wrong. T43 corrects the wording.
  - A Swedish aktiebolag must print its registered seat on invoices and letters (ABL 28 kap. 5 §), and the company page doesn't ask for it. T43 adds it.
  - From 2027-01-01, a German company with more than €800,000 turnover can't send PDF invoices to other German businesses any more. Smaller ones can until the end of 2027.
- **Sources:** the Swedish and German laws, the German VAT guidance, WCAG 2.2, and the libraries' own documentation and source, read on 2026-12-23 and linked in the specs.
- **Next:** the owner approves or asks for changes. Then app.md is updated and T38 can start.

### T37: both specs approved (2026-12-23)
- **Approved by the owner** ("Approve both"): SPEC-tasks and SPEC-sales, with the recommendations for all 9 open questions.
- **This approves the GEN-2 items:**
  - tasks: who has which task, when they finished it and what they commented, as new personal data
  - sales: copies of the company's ID numbers and bank details, buyers' names and addresses, amounts and payment dates, and stored PDFs. The ID numbers, bank details and PDFs are encrypted.
- **It also approves:**
  - `projects:manage`, a new right for Owners and Managers
  - `@dnd-kit/core` 6.3.1, `pdfkit` 0.21.0 and `@types/pdfkit` (all MIT), each installed in the task that needs it, with its DEP-3 review
  - two Noto Sans font files (OFL 1.1), and veraPDF to check the PDFs, both downloaded in T44
- **Decided with the recommendations, for tasks:**
  - Employees change every task they can see: their own and those in their projects.
  - Only Owners and Managers create projects.
  - Cards sort by due date and priority, not by hand.
  - Projects stay when their customer is deleted, without the link.
- **Decided with the recommendations, for sales:**
  - ZUGFeRD is the first extension after V1. V1 says when a PDF isn't enough for a German business.
  - The app doesn't email quotes or invoices. People send the PDF themselves.
  - For a customer in another country, the app explains the VAT risk and asks for a confirmation.
  - A paid invoice can be cancelled. It shows "To repay" until the money is returned.
  - Invoices are kept for 8 years in both countries, accepted quotes for 8 (Sweden) or 6 (Germany), and quotes that came to nothing for 2.
- **One detail added on approval:** the new "Aktiebolag" question on the Swedish company page has no default, so nobody issues an invoice without having answered it.
- **Changed in app.md:** the tasks and sales criteria and one row of the permission matrix in §5, the board and PDF libraries in §6, and the Deferred list in §13.
- **Changed in the other specs:** SPEC-jurisdiction (VAT rates by the day of supply, the aktiebolag's details, how long invoices are kept), SPEC-company (two Swedish fields), SPEC-privacy (the retention table) and SPEC-identity (the new right). The code for these comes with T38 and T43.
- **todo.md:** T37 is done, and T38 to T45 now match their specs.
- **Next:** commit and open a PR, on your word. Then T38, projects.

### T38: projects (built 2026-12-23)
- **Asked:** "Start T38", after T37 was merged (PR #57).
- **Built, as SPEC-tasks §3, §5 and §9 say:**
  - A project has a name, a description, people, maybe a customer, and a status: active, done or archived.
  - Owners and Managers create, change, finish, archive, restore and delete projects. The new right is `projects:manage`.
  - An Employee sees only the projects they're on. Any other project is "not found", and the totals don't count it.
  - The form finds a customer by typing. The same field can serve quotes and invoices later.
- **Decided while building, within the spec:**
  - An Employee isn't told who created a project, because that person may not be on it, and Employees see the names of the people on their projects only.
  - A change of status says which status it started from. A page that's behind changes nothing and shows the project as it is now.
  - Someone whose account is switched off stays on a project, marked. Once taken off, they can't be chosen until they're switched on again.
  - An archived project can be deleted too.
- **Privacy:**
  - The page that deletes a customer lists their projects, which stay without the link. What the company wrote in them can still be about the customer, and the page says so.
  - A person's export has the projects they're on or created, without the descriptions. A customer's has their projects, without the names of staff.
  - The staff notice has a new section, "Your projects", in Swedish, German and English. It says that the app makes no statistics about people from them.
  - COMPLIANCE.md classifies the new columns.
- **Found and fixed while building:**
  - Pressing Enter right after typing in the customer field chose the first customer of the list from before, so the wrong one. It now chooses only from the list for what's typed.
  - A long name in a message made the page wider than a phone, on every page with such messages.
  - COMPLIANCE.md and the staff notice gave different legal bases for who is on a project. Both now say the company's legitimate interest.
- **Left for T39, because it needs tasks:** counting a project's open tasks, refusing to delete a project that has tasks, refusing new tasks in one that's done, what happens to the tasks of someone taken off a project, and the speed test with 200 projects and 10,000 tasks.
- **No new packages, and no GEN-2 item beyond the ones approved with the spec.**
- **Tests:** 3,795 unit and database tests, 210 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities, GitHub has no open dependency or secret alerts, and gitleaks finds no secrets. The new pages were looked at in all four languages, light and dark, at desktop and phone width. Breaking eleven rules on purpose made a test fail each time.
- **For a local copy:** `pnpm db:migrate` adds the two new tables, and `pnpm db:seed` five projects in each demo company.
- **Next:** commit and open a PR, on your word. Then T39, the task list.

### T39: the task list (built 2026-12-23)
- **Asked:** "Start T39", after T38 was merged (PR #58).
- **Built, as SPEC-tasks §4 to §6 say:**
  - A task has a title, a description, maybe a project, maybe someone who has it, a due date, a priority and a status. Late tasks and tasks due today are marked.
  - The list opens on one's own open tasks, the soonest first. It filters by person, project, status and due date, and a project's page has the same list for its own tasks.
  - The task's page changes the status with one click.
  - An Employee sees and changes their own tasks and those in their projects. Any other task is "not found", and the totals don't count it.
  - Whoever is given a task hears about it in the bell.
- **What T38 left for now:**
  - Projects count their open tasks. One that has tasks can't be deleted, only archived, and one that's done takes no new tasks.
  - Finishing or archiving a project asks first when tasks are still open.
  - Someone taken off a project loses their open tasks there, and the form says how many before saving. Owners and Managers keep theirs.
- **Decided while building, within the spec:**
  - Someone taken off a project can still open the tasks they have finished there, but can't hand them to anyone.
  - An archived project's tasks leave the task list, and show on the project's own page.
  - An Employee can filter by a colleague only within a project, because those are the names they know. They see the names of the Owners and Managers there too, since a task can be given to them.
  - The bell speaks up only when a task gets a new assignee, not when anything else about it changes.
- **Privacy:**
  - A person's export has the tasks they have, created or changed last, without the descriptions. A customer's has the tasks of their projects, without the names of staff.
  - Deleting a person leaves their tasks to nobody, open or done.
  - The staff notice covers tasks, in Swedish, German and English. COMPLIANCE.md classifies the new columns.
- **Found and fixed while building:**
  - Choosing a person right after choosing a project lost the person when that project's people arrived a moment later. They now stay chosen.
  - After cancelling "Mark as done", the keyboard focus went to another button than the one it came from.
  - On a narrow tablet, a long priority in Swedish broke in the middle of the word.
- **No new packages, and no GEN-2 item beyond the ones approved with the spec.**
- **Speed:** with 10,000 tasks in 200 projects, and as many in another company, the list, each filter and each status answer within 300 ms (p95), for an Owner and for an Employee.
- **Tests:** 3,945 unit and database tests, 220 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities, GitHub has no open dependency or secret alerts, and gitleaks finds no secrets in the history. The new pages were looked at in all four languages and all five designs, some light and some dark, at desktop, tablet and phone width. 22 rules were broken on purpose. 21 made a test fail. The last one, leaving a deleted person's tasks to nobody, is also done by the database itself, so removing it from the code changed nothing.
- **For a local copy:** `pnpm db:migrate` adds the new table. `pnpm db:seed` adds 13 tasks to each demo company.
- **Next:** commit and open a PR, on your word. Then T40, the board.

### T40: the board (built 2026-12-23)
- **Asked:** "Start T40", after T39 was merged (PR #59).
- **Built, as SPEC-tasks §7 says:**
  - The tasks show as a list or as a board, on the task page and on a project's page. The board has a column for To do, In progress and Done, with the number of tasks in each.
  - A card moves in three ways: by dragging it with the mouse or a finger, with the keyboard, and through "Move to…" in its menu. A screen reader hears each step.
  - It moves at once, and goes back with a message if the server refuses.
  - On a phone, one column shows at a time, with the three as tabs.
  - The server needed no changes: the board uses the list's routes and the move from T39.
- **Decided while building, within the spec:**
  - Letting go of a card outside the columns changes nothing.
  - An archived project's board can only be read.
  - A phone's open tab is in the address, so a reload or a link shows the same column.
  - When two moves of one card follow each other quickly, the second waits for the first, and starts from what the server has.
  - "Show more" asks for two pages at most, because the general limit is 100 requests a minute.
- **Found and fixed while building:**
  - A refused card went back below others with the same date and priority. It now goes back to its own place.
  - Dropping a card above the board, over the filters, still moved it.
  - The project page kept its old number of open tasks after a move on its board, and it asks before finishing a project because of that number. It now counts again.
  - In two of the designs the columns were hard to tell from the page, so they have an edge now.
- **New package: `@dnd-kit/core` 6.3.1,** approved with the spec. Its review (DEP-3):
  - MIT, 47 million downloads a week, signed, no install scripts, not deprecated. The last release is from 2024-12-05, which the spec weighed.
  - It brings `@dnd-kit/accessibility` 3.1.1 and `@dnd-kit/utilities` 3.2.2, both MIT and from the same authors. `tslib` was already here.
  - Its code has no style tags, network calls, storage or `eval`, so the CSP is as strict as before.
  - It loads only when someone opens the board, which is 18 kB compressed in all. One file of ours knows it, and the menu works without it.
- **Speed:** with 10,000 tasks, the three columns asked for at once answer within 300 ms (p95), for an Owner and for an Employee.
- **Tests:** 3,961 unit and database tests, 230 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities, GitHub has no open dependency or secret alerts, and gitleaks finds no secrets in the history. The board was looked at in all four languages and all five designs, some light and some dark, at desktop, tablet and phone width. 19 rules were broken on purpose, and a test fails for each. One needed a new check first: that the keyboard focus follows a card moved with the mouse.
- **Not tested:** dragging on a real phone or tablet, and in Safari or Firefox. The browser tests use a simulated finger in Edge.
- **Next:** commit and open a PR, on your word. Then T41, comments.

### T41: comments (built 2026-12-23)
- **Asked:** "Start T41", after T40 was merged (PR #60).
- **Built, as SPEC-tasks §8 and §9 say:**
  - A task's page has its comments, like a conversation: the oldest on top, the 20 newest shown, and **Show earlier** above them.
  - Whoever can open the task reads and writes them. The author changes and deletes their own, and an Owner or a Manager can delete anyone's. In an archived project they can only be read.
  - Whoever has the task and whoever created it hear about a new one in the bell, if they can still open the task.
  - Deleting someone else's comment is in the security log, with whose it was and without its text.
- **Decided while building, within the spec:**
  - The customer notes and the comments now share one component and one set of rules, so they can't drift apart. The notes look the same as before.
  - After you add a comment, or open a task again from the bell, the page also shows what others wrote meanwhile. It leaves a comment you're changing alone.
  - Several comments in one bell line say "New comments on Fix the boiler, the latest from Anna". SPEC-notifications had "Anna and 9 others", but the count is of comments, not of people, so that could be untrue. The spec is corrected.
  - The page says who can read a comment, which differs with and without a project, and asks people to leave out health and other private details.
  - Deleting a task says that its comments go too, and doesn't ask about a half-written one.
- **Privacy:**
  - A customer's export has the comments on their projects' tasks, without the names of staff. A person's says when they commented, not what. The company's has everything.
  - Deleting a person leaves their comments as "A former member".
  - The staff notice covers comments, in Swedish, German and English. COMPLIANCE.md classifies the new columns.
- **No new packages, and no GEN-2 item beyond the ones approved with the spec.**
- **On the website:** Tasks no longer says "being built", because app.md now has all of its criteria ticked. That shows with the next deploy.
- **Speed:** a task with 5,000 comments, among 10,000, shows its newest page and one from the middle within 300 ms (p95), for an Owner and for an Employee.
- **Tests:** 4,028 unit and database tests, 237 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities, GitHub has no open dependency or secret alerts, and gitleaks finds no secrets in the history. The comments were looked at in English, Swedish and Arabic, light and dark, at desktop and phone width, in the default design. German is covered by the browser tests. 29 rules were broken on purpose, and a test fails for each. One needed a new check first: that refreshing the list leaves a comment being changed alone.
- **For a local copy:** `pnpm db:migrate` adds the new table. `pnpm db:seed` adds 7 and 6 comments to the demo companies.
- **Next:** commit and open a PR, on your word. That completes the `tasks` module. Then T42, quotes.

### T42: quotes (built 2026-12-24)
- **Asked:** "Start T42", after T41 was merged (PR #61).
- **Built, as SPEC-sales §3, §4 and §7 say:**
  - Owners and Managers write quotes: a customer, up to 100 lines, a valid-until date, a reference, a text and the document's language.
  - The server works out every total. The browser can't send one, nor a VAT percentage, a number or a date of sending (INP-4).
  - **Mark as sent** gives the quote its number and today's date, copies everything it prints, and locks it. The page lists what's missing first, with links to it.
  - The customer's answer is entered as accepted or rejected, and can be undone. An expired quote can still be accepted, after a question.
  - **Copy to a new draft** is how a sent quote gets corrected.
  - The list has search, and filters for status, year and customer. What's searched for never gets into an address or a log.
  - The company's country locks with its first quote, and the number format with the first sent one.
- **Decided while building, within the spec:**
  - One extra route, `GET …/quotes/basis`. The form needs to know whether the company is exempt from VAT and which of its details are missing. The company page is for Owners only, and Managers write quotes too.
  - The quote is shown as it will be printed, in its own language and left to right, also when the app is in Arabic.
  - No bank account on a quote, because there's nothing to pay yet.
  - When two people work on the same quote, the slower one is told, and nothing is overwritten.
  - An accepted quote whose customer was deleted can't be undone any more, because it's only kept since it was accepted.
  - An Employee who opens a quote's address reads that the page isn't part of their role.
- **Privacy:**
  - The seller's details in a sent quote are encrypted, bound to that quote.
  - Deleting a customer deletes their drafts and the quotes that weren't accepted. Accepted ones stay until the end of the 8th year in Sweden or the 6th in Germany, and the page says so first.
  - Quotes are in the exports of the company, of a customer and of a person (only numbers and dates there).
  - The staff notice covers quotes, in Swedish, German and English. COMPLIANCE.md classifies the new columns.
- **Found and fixed while building:**
  - An Employee who typed the address got an empty list instead of being told that the page isn't for them. The server had refused the data all along.
  - "The draft is saved" didn't get the keyboard focus when the quote took a moment to load.
  - A field and the box around it had the same name, so a screen reader said it twice.
  - "Sent" and "Expired" had the same colour in three of the designs.
- **Not there yet:** the PDF and the logo on it (T44), making an invoice of a quote (T43), and the nightly deletion of quotes past their date (T43).
- **No new packages, and no GEN-2 item beyond the ones approved with the spec.**
- **Two older browser tests failed now and then, and are fixed.** Neither was a fault in the app:
  - One closed the window before its comment was sent, because it took the words in the text box for the comment.
  - Three sign-up tests started their clock before the server did. On a busy computer the sign-up then looked too fast, like a bot's, and got no email, as designed.
- **Tests:** 4,276 unit and database tests, 248 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities, GitHub has no open dependency or secret alerts, and gitleaks finds no secrets in the history. The new pages were looked at in English (light) and Arabic (dark), at desktop and phone width, in the default design. 11 of the server's rules were broken on purpose, and a test fails for each.
- **For a local copy:** `pnpm db:migrate` adds the three new tables. `pnpm db:seed` fills in both demo companies' details and gives them quotes in every status.
- **Next:** commit and open a PR, on your word. Then T43, invoices.
- **Security pass 2** still runs before the first deploy. The owner decides when that is.

### T43: invoices (built 2026-12-24)
- **Asked:** "Start T43", after T42 was merged (PR #62).
- **Built, as SPEC-sales §5, §7, §8 and §10 to §12 say:**
  - Owners and Managers write invoices, or make one from an accepted quote with **Create invoice**. It takes over the customer, lines, reference, text and language. A quote has one invoice at a time.
  - **Check and issue** opens a page that shows who pays how much, by when and to which account, with the invoice as it will be printed. It lists everything that's missing, with a link to where it's filled in.
  - Issuing gives the invoice the next number, today's date and its due date, copies everything it prints, and locks it. Twenty issued at the same moment get twenty numbers in a row, and a failure leaves no gap.
  - **An issued invoice can't be changed, not even in the database:** four triggers refuse it. Only the links to a deleted customer, quote or person are emptied.
  - The VAT rates are those of the last day of supply. If a rate changed within the period, the page says from which day, and asks for one invoice for each.
  - A customer in another country needs a confirmation that VAT of the company's own country is right. A German company reads when a PDF stops being enough between businesses, and has to confirm once it isn't.
  - An exempt company is warned when this year's invoices pass its country's limit.
  - The list shows drafts, open and overdue invoices, with the same search and filters as the quotes.
  - A Swedish company now says whether it's an aktiebolag, and if so, its seat. Both are printed, because the law asks for it.
  - The nightly job deletes invoices and quotes once the time the law asks for is over.
- **Decided while building, within the spec:**
  - **Issuing compares everything the invoice prints, not only the total.** Only the day may move on: an invoice gets the date it's issued on. If the bank account, an address or a line changed while the review page was open, nothing is issued and the page shows it as it is now. I found this when checking the threat model: a new bank account doesn't change the total, so comparing only that would have missed it.
  - Copies and invoices from quotes start without the days of supply, so an old date is never taken over by mistake.
  - The review page is the confirmation. No second question comes after it.
  - What had to be confirmed is one column, and who and when are the ones who issued it and the issue date.
  - What was done in 2026 but is invoiced in 2027 is covered by neither of Germany's exceptions for PDFs, so the app asks for the confirmation then. Checked in § 27 Abs. 38 UStG on 2026-12-24.
  - The hint about where invoices are stored says "an EU country that may not be Sweden", because we only know that the server is in Europe (EU country).
- **Privacy:**
  - The company's details and bank accounts in an issued invoice are encrypted, bound to that invoice.
  - Deleting a customer deletes their drafts. Issued invoices stay until the end of the 8th year after their year of issue, and the page says so first.
  - Invoices are in the exports of the company, of a customer and of a person (only numbers and dates there).
  - Each issued invoice is in the security log, with who and when, and without amounts or names.
  - The staff notice covers invoices, in Swedish, German and English. COMPLIANCE.md classifies the new columns.
- **Found and fixed while building:**
  - The restore from a backup put invoices back before their lines, which the new lock would have refused. It now restores the lines first.
  - On a phone, a long total ran out of its box, and an empty column stood beside the buyer's address.
  - **When a session ended, signing in again sometimes opened the start page** instead of the page you were on. The app and the page both notice the ended session, and the slower of the two overwrote the way back. It affected most pages, not only the new ones. The eleven copies of that code are now one function, and two browser tests hold back each answer in turn.
- **Not there yet:** the PDF and the logo on it (T44), and payments, cancellations and the overdue notification (T45).
- **No new packages, and no GEN-2 item beyond the ones approved with the spec.**
- **Speed:** the lists, the review and one full document answer within 300 ms (p95) with 10,000 quotes and 10,000 invoices, with as many in another company.
- **Tests:** 4,502 unit and database tests, 256 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities, GitHub has no open dependency or secret alerts, and gitleaks finds no secrets in the history or the new files. The new pages were looked at in English at desktop width, and in Swedish and Arabic at phone width, for the Swedish and the German demo company. 10 of the server's rules were broken on purpose. A test failed for 9. The tenth needed a new check: that the notice about German e-invoices goes by the day of supply.
- **For a local copy:** `pnpm db:migrate` adds the two new tables, the lock and the aktiebolag field. `pnpm db:seed` gives both demo companies bank accounts and invoices.
- **For the first deploy:** the lock needs a database user that may create triggers, as the security log's does. That check is on the list already.
- **Next:** commit and open a PR, on your word. Then T44, the PDFs.
- **Security pass 2** still runs before the first deploy. The owner decides when that is.

### T44: PDFs of quotes and invoices (built 2026-12-24)
- **Asked:** "Start T44. When checks are green, merge ur self without asking for approval, and turn auto fix automatically after creating a pull", after T43 was merged (PR #63).
- **Decided by the owner:** from now on, a finished and checked task gets its pull request without asking, with Auto-fix on, and is merged once its checks are green. Deploys, specs, GEN-2 items, new packages and starting the next task still wait for the owner.
- **PDFKit stays.** The first step was one file and veraPDF, the free checker the spec names. It passes as PDF/A-3b, and so do the final files: 12 invoices (both countries, with and without the small-business exemption, in Swedish, German and English) and 2 quotes with logos, one of them over 6 pages with Greek and Cyrillic text.
- **Built, as SPEC-sales §9 says:**
  - A sent quote and an issued invoice have a **Download PDF** button. The PDF is in the document's language, with the logo, everything the page shows and "Page 1 of 2".
  - It's made once, right after sending or issuing, and kept. If that fails, the document is still out, and its PDF is made when someone first opens it.
  - On the disk it's encrypted and bound to its document. A file that was changed, swapped or lost is refused and logged, and the page says what's wrong.
  - Characters the PDF's fonts don't have, such as Arabic letters or emoji, are marked while someone types. A quote or invoice with them can't go out, and the page lists where they are.
  - The PDFs are in the exports of the company and of a customer. They're deleted with their documents, and the nightly job removes any that nothing points to.
- **Decided while building, within the spec:**
  - The page and the PDF take their words, dates and amounts from the same code, so they can't differ.
  - The database lets an issued invoice's file name and checksum be written once, and never changed.
  - A logo is made smaller before it goes into a PDF. A JPEG in print colours (CMYK) can't be in this kind of file, so the company page says that quotes and invoices go out without it.
- **Privacy:** the PDFs hold what the page shows, and no names of staff, internal IDs or paths, in the text or the file's properties. Only Owners and Managers can download them. COMPLIANCE.md has the new columns and files.
- **Found and fixed while building:**
  - If the database's answer got lost at the wrong moment, the app deleted a PDF its row already pointed to, and an issued invoice's row can't be corrected. The file now stays, and the nightly job removes it if nothing needs it.
  - **A download manager can take a PDF from the page.** IDM runs on the computer this was built on: it takes the file over, and the page gets an empty answer. The page no longer saves an empty file then. The same thing was seen with exports in T28, and was put down to the browser.
- **New packages: `pdfkit` 0.21.0 and `@types/pdfkit` 0.17.7** (development only), approved with the spec. Their review (DEP-3):
  - `pdfkit`: MIT, 22 million downloads a week, four maintainers, no install scripts, not deprecated, last release 2026-11-20. It isn't signed with npm's provenance.
  - It brings 8 packages, all MIT and without install scripts: `fontkit`, `linebreak`, `png-js`, `brotli`, `dfa`, `restructure`, `unicode-properties` and `unicode-trie`. The other 3 it uses were already here: `fflate`, `@noble/hashes` and `@noble/ciphers`, all MIT.
  - Only the server uses it, in one file of ours. The browser never loads it.
  - `@types/pdfkit`: MIT, from DefinitelyTyped, types only.
- **New files: Noto Sans Regular and Bold** (OFL 1.1), kept as downloaded. A test checks their hashes (`data/README.md`).
- **Known limits:** a damaged PDF has to come back from a backup. An export can be at most 4 GB. The PDFs aren't tagged for screen readers (SPEC-sales §20), but the page is accessible.
- **Not there yet:** payments, cancellations and the overdue notification (T45).
- **Speed:** issuing an invoice with 100 lines of long text and a logo takes 0.4 seconds, PDF included, on the computer this was built on. The limit is 3 seconds. It's measured again on Hostinger after the first deploy.
- **Tests:** 4,624 unit and database tests, 262 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities, and GitHub has no open dependency or secret alerts. For both countries, with and without the exemption and in the three languages, every field the law asks for is read back from the finished PDF (app.md §12, criterion 3). The new buttons and notes were looked at in English at desktop width, and in Arabic and German at phone width. 6 of the server's rules were broken on purpose. A test failed for 5. The sixth, two people opening an invoice's PDF for the first time at the same moment, needed a wider test and has it now.
- **For a local copy:** `pnpm install`, then `pnpm db:migrate`, which adds the PDFs' columns.
- **Next:** T45, payments and cancellation invoices, on your word.
- **Security pass 2** still runs before the first deploy. The owner decides when that is.

### T45: payments and cancellation invoices (built 2026-12-25)
- **Asked:** "Start T45", after T44 was merged (PR #64). It goes out the way the owner decided with T44: a pull request with Auto-fix on, merged once its checks are green.
- **Built, as SPEC-sales §6 says:**
  - **Mark as paid** asks for the day the money arrived, from the first day of supply to today. It can be corrected or undone.
  - **Overdue invoices:** the nightly job tells Owners and Managers in the bell, once per invoice.
  - **Cancel invoice,** for Owners with a fresh 2FA code, makes a cancellation invoice (*kreditfaktura*, *Stornorechnung*): the next number, today's date, every amount below zero, and the number and date of the invoice it cancels. Both stay, and lead to each other.
  - **"To repay"** shows on the cancellation when the invoice was already paid, until the day the money went back is entered.
  - **"Copy to a new draft"** is the main button of a cancelled invoice, for the corrected one. The quote it came from is free again.
- **Decided while building, within the spec:**
  - A cancellation has a status of its own, "Cancellation", so the list doesn't call it open or paid.
  - It asks nobody to pay: no due date, no payment terms and no bank accounts.
  - It keeps the number and date of the original itself, because the law lets the original go a year earlier.
  - Once an invoice is cancelled, its payment can't change any more. Only the repayment can.
  - The copy of a cancelled invoice keeps the days of supply. Any other copy starts without them.
  - A cancelled invoice doesn't count towards the small-business limit.
- **Privacy:** the exports say when something was paid and repaid, and which invoices a person entered a payment for. Deleting a person empties that. The staff notice says it in its three languages, and COMPLIANCE.md has the eight new columns.
- **Found and fixed while building:**
  - What the page said about one document, such as "It's marked as repaid", stayed on screen when a link led straight to another. Quotes had it too, after going back from a copy.
  - An English cancellation's PDF had a space in its file name, so the browser saved it as `invoices.pdf`.
  - One new test passed or failed by chance, because its clock stood still. It doesn't any more.
- **No new packages, and no GEN-2 item beyond the ones approved with the spec.**
- **Speed:** the lists still answer within 300 ms (p95) with 10,000 invoices, in every status.
- **Tests:** 4,704 unit and database tests, 263 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities, and GitHub has no open dependency or secret alerts. A sale goes from quote to repaid in the browser for a Swedish and a German company. 12 cancellation PDFs (both countries, with and without the exemption, in three languages) pass veraPDF. The new pages were looked at in English at desktop width, in Arabic at phone width, and one of them in German at phone width. 10 of the server's rules were broken on purpose, and a test failed for each.
- **Not tested:** a real phone, Safari and Firefox.
- **For a local copy:** `pnpm db:migrate` adds the new columns. `pnpm db:seed` gives paid and cancelled invoices only to a demo company that has no invoices yet.
- **Next:** Checkpoint F, on your word.
- **Security pass 2** still runs before the first deploy. The owner decides when that is.

### Checkpoint F: tasks and sales (approved 2026-12-25)
- **Asked:** "Start Checkpoint F", after T45's merge (PR #65).
- **What it covers:** the T37 specs and T38 to T45, merged as PRs #57 to #65: projects, tasks with their board and comments, quotes, invoices, their PDFs, payments and cancellation invoices.
- **How it was checked:** each security rule and threat-model row phase 6 touches was matched to the test that proves it, and the server code of both modules was read again as a whole. Then 21 pages were walked through in the running app, for a Swedish and a German company, in four languages, at 1440 and 375 px, light and dark: 336 views. None had an accessibility violation, cut-off text, a missing translation or a console error.
- **Found and fixed: two bugs, both older than phase 6.**
  - **When a database query failed, the log got the values it held** (LOG-2, a Critical rule): a session ID, an email address or what someone had typed. It could happen anywhere in the app. The sign-in library also printed such errors to the console, past the rules for the log. Errors are now logged without their values, in one place, and the library's lines go through it. Nothing was exposed: no version with a database has been deployed. security_Rules.md's Report has it.
  - **A save could answer with an error after it had already saved,** so the person would save it twice. It took about 20 saves in the same moment: more than 50 queries were then waiting for one of the 5 database connections, and the next one was refused. 500 can wait now, and they're answered within a second.
- **CI on `main` was red once in this phase,** after T41's merge (1 of 4,028 tests). It was the second bug, not the test. `main` is green again at `c8d3b68`, but only because the bug needs a busy moment.
- **Two missing proofs are now written:** a paid and cancelled invoice comes back from a backup exactly as it was, and script text shows as plain text on a cancellation.
- **Two browser tests could fail by chance:** they took the newest email before the one they wanted had arrived. The app sends emails after its answer on purpose (AUTH-5). The tests now wait for the right one. With the emails slowed down by a second, both failed before the change and pass after it.
- **A third failed on the pull request,** in one of its two CI runs: the website's language switch. The page can't react while its 3D world starts, and CI draws that in software, so the switch took longer than the 5 seconds the test waited. Drawn the same way here on a crowded processor, 3 of 8 runs failed. Every wait in the website's tests is 30 seconds now, and 16 of 16 pass. The language always switched, and no website code changed.
- **Ticked in app.md:** deleting a customer or an employee, open since T28. The first records the law says to keep now exist, and stay unchanged until their last day. The line said they'd be "anonymised", which an issued invoice can't be, so it now says what happens.
- **Also checked:** `pnpm audit` finds no known vulnerabilities, GitHub has no open dependency or secret alerts, and gitleaks finds no secrets in the 150 commits it scanned.
- **No new packages, no database change and no GEN-2 item.**
- **Tests:** 4,715 unit and database tests and 263 browser tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. The tests for both bugs failed before their fix.
- **The website speed tests failed twice while other programs kept the computer busy** (3.7 and 2.7 s, limit 2.5 s). No website code changed. The last 20 runs, measured next to the processor's load, all passed: 1.1 to 1.4 s when it was under 60% busy, and up to 1.8 s above that. CI runs them again on the PR.
- **Not tested:** a real phone or tablet, Safari and Firefox.
- **Still open, by design:** what waits for later modules (tasks/todo.md, Checkpoint F), and what waits for the first deploy: security pass 2, the nightly job on Hostinger, the first restore test (DB-4) and measuring a PDF there.
- **Approved by the owner** ("Approve Checkpoint F"). The approval covers phase 6 as built, not a deploy: the owner still decides when the first one happens.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that T46, the specs for calendar and finance, on the owner's word. The owner approves them before anything is built.

### T46: the specs for calendar and finance (approved 2026-12-25)
- **Asked:** "Start T46", after Checkpoint F's merge (PR #66).
- **Written:** [SPEC-calendar](spec/SPEC-calendar.md) (T47 to T49) and [SPEC-finance](spec/SPEC-finance.md) (T50 and T51). No code yet, and nothing was installed.
- **Approved:** "Approve both", with the recommendation for each of the nine open questions.
- **Decided for the calendar:**
  - An Employee changes appointments where they're the only person. Owners and Managers change all of them.
  - People are told in the bell when they're put on an appointment, when it moves and when it's gone.
  - Deleting a customer deletes the appointments with them.
  - Appointments are kept for two years after they end.
- **Decided for finance:**
  - An Employee's expense needs an Owner's or a Manager's approval. A Manager can't approve what they paid themselves.
  - The app tracks paying people back, with one date per expense.
  - The monthly figures are without VAT.
  - The chart is our own SVG, not Recharts.
  - Approvers hear about a sent expense, and the sender about a rejected one.
- **No new packages in either.** FullCalendar's view with a column per person costs from $480. The free libraries bring many packages or a second framework, so the calendar is our own. Recharts, which app.md named for the chart, brings ten.
- **What the approval covers (GEN-2 and rules):**
  - calendar: who is where, when and with which customer, and colleagues seeing approved leave as "Absent"
  - finance: who bought what and what they're owed, photos and PDFs of receipts (encrypted, up to 5 MB each and 2 GB per company), and the right `expenses:approve` for Owners and Managers
  - the country lock by a company's first expense
  - five new kinds of notification
- **Found while writing:**
  - An expense has to lock the company's country, like a quote or an invoice does. Otherwise its amounts would change currency. T50 adds it.
  - Both countries want a receipt that came as a file kept in the format it came in. So PDFs are stored untouched, and the form asks people to keep the original of everything else.
  - A PDF can't be checked for scripts reliably with anything free. The server never opens one, and the app only offers it as a download.
  - Without a limit, colleagues could look up two years of someone's absences in the calendar. They'd see them from the current week on.
- **Sources:** the Swedish and German laws, the German tax ministry's rules for digital records in the 2026 edition, Skatteverket, caniuse, WebKit's bug tracker, FullCalendar's price page and the npm registry, read on 2026-12-25 and linked in the specs. That both countries' clocks agree was checked with Node, for every hour from 2020 to 2039.
- **Changed on approval:** app.md (§2, §5, §6 and §13), SPEC-company, SPEC-identity, SPEC-jurisdiction, SPEC-notifications, SPEC-privacy, SPEC-staff, and T47 to T51 in tasks/todo.md.
- **Corrected on approval:** the calendar spec said what happens when someone also works for another company. An account has belonged to one company since T23a, so that rule had nothing to protect. Nothing the owner decided depends on it.
- **Next:** T47, appointments.

### T47: appointments (built 2026-12-25)
- **Asked:** "Start T47", after T46's merge (PR #67).
- **Built,** as [SPEC-calendar](spec/SPEC-calendar.md) §3 to §6 and §8 to §11 say:
  - Appointments with a title, start and end, one or more people, and an optional customer, place and notes. Everyone sees them all. An Employee changes only the ones where they're the only person.
  - Stored in UTC and shown by the company's clock. A time in the hour the clocks skip is refused, with the reason.
  - A warning when someone is booked already or on approved leave, with **Save anyway** and **Change the time**.
  - The week as a list, grouped by day, at every width. It marks double-bookings, absences and public holidays.
  - Three new kinds of notification, exports, deleting a person or a customer, the two-year deletion, and a section in the staff notice.
  - Fictional appointments in both demo companies.
- **The impact assessment for leave was looked at again** (COMPLIANCE.md §6), because colleagues now see "Absent" in the calendar. They see it from the current week on, never the type and never that a request is waiting. The conclusion is the same: the risk that's left isn't high.
- **Decided while building,** where the spec left it open (SPEC-calendar §21):
  - A changed time asks about everyone on the appointment, and the same time only about the people who are new.
  - Whoever is put on or taken off hears just that, not that it changed as well.
  - An absence in an earlier week is left out of the warning and the marks too, for people who may not open that leave.
  - A customer's deletion takes their appointments along without a notification. The deletion page says how many.
- **GEN-2:** only what the owner approved with the spec: who is where and when, colleagues seeing "Absent", and the three notifications.
- **No new packages.** One database change: migration 0025 adds two tables.
- **Tests:** 5,003 unit and database tests, 274 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities.
- **Not tested:** a real phone, Safari and Firefox.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that T48, the day and week views, on the owner's word.

### T48: day and week views (built 2026-12-25)
- **Asked:** "Start T48", after T47's merge (PR #68).
- **Built,** as [SPEC-calendar](spec/SPEC-calendar.md) §7 says:
  - **Week** and **Day** on a grid of hours, from 07:00 to 19:00 and further when something is earlier or later. Below 768 px the week stays a list, and a day keeps its hours.
  - Appointments at the same time sit side by side. Double-bookings and absences are marked with an icon and in words.
  - Public holidays and who is absent are in the day's heading, and a line shows the current time at the company.
  - With a mouse, clicking an empty half hour opens the form with that time.
  - The address holds the view, the day and whose calendar it is. Links from before still open the same week.
- **Decided while building,** where the spec left it open (SPEC-calendar §22):
  - A week shows two appointments side by side, or three on a wide window. The others are counted, as "+5", which opens the day with all of them. The count shows it when one of them is double-booked or has someone absent.
  - An appointment past midnight doesn't stretch the grid to the whole night. It shows an hour of it, with "From 22:00" or "Until 06:00".
  - A tap on an empty slot does nothing on a touch screen, because it can be the start of scrolling.
- **Speed:** with 20,000 appointments of 50 people, and as many in another company, every question about a week or a day stays within the 300 ms (p95). The server needed no change.
- **No new packages, no database change, no change to the CSP and no GEN-2 item.**
- **Tests:** 5,098 unit and database tests, 278 browser tests and the 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities.
- **Not tested:** a real phone or tablet, Safari and Firefox.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that T49, the staff view, on the owner's word.

### T49: the staff view (built 2026-12-25)
- **Asked:** "Start T49", after T48's merge (PR #69).
- **Built,** as [SPEC-calendar](spec/SPEC-calendar.md) §7 and §8 say:
  - **Staff** is the third view: one day, with a column for everyone who's active, by name. Below 768 px it's a list grouped by person.
  - Approved leave shades the whole column, or the half before or after 12:00. The word "Absent" is under the name, never the type of leave.
  - Colleagues see absences from the current week on. The server decides that, as in the other views.
  - With many people the grid scrolls in its own box, and the names and the hours stay in sight.
- **Decided while building,** where the spec left it open (SPEC-calendar §23):
  - An appointment with several people is in each of their columns. Each column marks only its own person, so it's clear who is double-booked.
  - Someone who was switched off has a column on the days they still have something, marked "Switched off". Otherwise nobody would see that those appointments need someone else.
  - Clicking an empty half hour in someone's column opens the form with that person and time. An Employee can only do that in their own column.
- **With this the calendar and staff parts of app.md §5 are complete,** so the public website no longer says "Being built" for them.
- **No new packages, no database change, no change to the server or the CSP, and no GEN-2 item.**
- **Tests:** 5,113 unit and database tests, 281 browser tests and the 4 website speed tests, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities.
- **Speed tests that failed once,** on this computer, in parts T49 doesn't change:
  - In the full database run, 3 speed tests for 10,000 invoices went over their time while other checks ran beside it. Alone, that file passes.
  - One of the 4 website speed tests failed in its first run and passed in the next four. What it measured that first time wasn't kept.
- **Not tested:** a real phone or tablet, Safari and Firefox.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that T50, expenses, on the owner's word.

### T50: expenses (built 2026-12-26)
- **Asked:** "Start T50", after T49's merge (PR #70). While it was being built: "after this PR finishes stop for the day". So T51 waits for the owner's word.
- **Built,** as [SPEC-finance](spec/SPEC-finance.md) §3 to §7 and §9 to §12 say:
  - An Employee takes a photo of a receipt or chooses a PDF, fills in the amount and what it was for, and sends it. An Owner or a Manager finds it in the bell and approves or rejects it.
  - Nobody except an Owner approves money to themselves. An approved expense is only ever cancelled, with a reason, and copied to a corrected one.
  - What a person paid shows "To pay back" until someone enters the day they got it.
  - The list opens on what waits, with filters for status, month and person, a search, and the sum of what matches.
  - The VAT inside an amount, and the amounts above which a receipt has to be a full invoice, are in `jurisdiction`.
  - An expense locks the company's country. Exports hold the receipts, deleting a person shows what's still open with them, the nightly job deletes what's past its date, and the staff notice has a section about it.
- **Decided while building,** where the spec left it open (SPEC-finance §22):
  - A receipt that doesn't get through stays on the expense's page, to be sent again. It's only in that tab's memory.
  - Whoever entered a rejected expense can also change its receipt, because the receipt can be what was wrong.
  - Someone correcting an expense that was approved in the meantime is told so, and isn't asked about changes that can't be saved any more.
  - For days before the VAT rates the app knows (2023-07-01 in Sweden, 2021-01-01 in Germany), only "No VAT to deduct" can be chosen.
- **GEN-2:** only what the owner approved with the spec: the new personal and financial data, JPEG and PDF uploads of up to 5 MB each and 2 GB per company, the right `expenses:approve`, the country lock, and two notifications.
- **No new packages, no third-party service, and no change to the CSP.** One database change: migration 0026 adds a table.
- **Also changed:** the customer, quote and invoice lists now share one search field and the code behind it with expenses, and so do the pages of one quote, invoice and expense. That took out about 430 lines there.
- **Tests:** 5,349 unit and database tests, 292 browser tests and the 4 website speed tests.
  - New ones cover the whole path in a browser from a phone photo to being paid back, script text in every field of an expense (INP-2), the exact receipts coming back from a backup, and lists of 10,000 expenses within 300 ms (p95).
  - The full runs first failed on tests that didn't know about expenses yet: the lists of the nightly job's steps, the headings of the staff notice, and one that now asks for more routes than one address may in a minute. Those are updated.
  - Three timing tests failed once on this computer while other checks ran beside them, and passed when they ran without that: a sign-in's timing (AUTH-5), the list of waiting expenses, and one for the rate limiter.
- **Not tested:** a photo from a real iPhone, a real phone or tablet, Safari and Firefox. Uploading 5 MB on Hostinger waits for the first deploy.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. Then a stop for the day. After that T51, the monthly overview, on the owner's word.

### T51: the monthly overview (built 2026-12-26)
- **Asked:** "continue", after T50's merge (PR #71), with T51 next and GitHub's checks close to their time limit.
- **Built,** as [SPEC-finance](spec/SPEC-finance.md) §8 says:
  - Expenses has a second tab for Owners and Managers: twelve months of a year with income, expenses and profit, as a chart and as a table with the same numbers.
  - Income counts on the day an invoice was paid, and a repayment on the day it was paid back. Expenses are the approved ones, by their day. Everything is without VAT.
  - A month's expenses lead to the list. The page says what isn't in the figures.
- **Decided while building,** where the spec left it open (SPEC-finance §23):
  - The figures above the chart are its legend. Pointing at a month, or tapping it, shows that month there.
  - The chart sets the pattern for the ones in T53 and T54, and DESIGN.md describes it. Some chart colours changed: in Sky the two bars were too alike, and some others were too bright on a dark card.
  - In Arabic the table's figures line up on the right too, since they're read from left to right.
  - The demo companies got a year of paid invoices and expenses, so the overview has something to show.
- **GitHub's checks** had come to 26 of the 30 minutes they may take. They now run in three parts at once, each with a database of its own, and **CI** passes only when all three do. Every check still runs.
  - The first run in parts failed: the browser tests had always relied on the database tests to make their tables first. Now they make their own, so they also work on a fresh copy of the project.
- **Tests that would have failed on their own:** some tests are set on a fixed day, and their sign-ins ended eight hours after it by the computer's own clock. The expense tests would have failed from the evening of 26 December, and those for invoices, staff, tasks and the calendar from January 2027. One speed test needed more invoices this year than there are in January. All are fixed, and were found by running the database tests with the clock set 400 days ahead. In that run only two others failed, which compare with the database's own clock, and that one wasn't moved.
- **No GEN-2 item, no new packages, no database change, and no change to the CSP.** One new route, for Owners and Managers, answers with sums alone.
- **Tests:** 5,379 unit and database tests, 299 browser tests and the 4 website speed tests, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. `pnpm audit --prod` finds no known vulnerabilities.
  - Breaking four rules of the overview on purpose, one at a time, made a test fail every time.
  - In the full run one of them failed, a speed test for the invoice list, which T51 doesn't change: 378 ms, with a limit of 300. On its own that file failed once in eight runs, while other programs were using this computer too.
  - With 10,000 invoices and 10,000 expenses in each of two companies, the overview answers within 300 ms (p95).
- **With this the finance part of app.md §5 is complete,** so the public website no longer says "Being built" for it.
- **Not tested:** a real phone or tablet, Safari and Firefox.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that Checkpoint G and security pass 3, on the owner's word.

### Checkpoint G: calendar and finance, with security pass 3 (approved 2026-12-26)
- **Asked:** "Start Checkpoint G", after T51's merge (PR #72).
- **What it covers:** T46 to T51, merged as PRs #67 to #72: appointments, the day, week and staff views, expenses with receipts, and the monthly overview. With it, security pass 3: every rule in security_Rules.md, with the focus on money, PDFs and uploads.
- **How it was checked:** each rule and each abuse in the threat models of sales, calendar and finance was matched to the test that proves it. Then the app was attacked on purpose: wrong amounts, millions of damaged files, and people acting at the same moment. The numbers are in security_Rules.md's Report.
- **INP-4 (prices worked out on the server) and INP-5 (uploads) pass for the first time.** Pass 1 couldn't check them, since nothing had prices or uploads then.
- **Found and fixed: four small gaps, and no way in.**
  - Five routes that delete something ignored a body sent to them, instead of refusing it (INP-1).
  - The time a change started from had no longest length (INP-1). A new test now finds any field without a limit, in every route.
  - A picture could have any number of parts. One made of 1.3 million empty ones took the server half a second and 290 MB of memory (INP-5). It's now refused in about a millisecond.
  - The security log said who issued an invoice, but not which one (LOG-1).
- **One GEN-2 item, part of this approval:** the tighter limit on uploads, which is 1,000 parts for a picture and 100 scans for a JPEG. The most in this project's own 36 pictures is 329 parts and 10 scans.
- **Two proofs were missing and are now written:** script, formula and SQL text in an invoice and in an expense.
- **Two tests got more time** ("20 quotes" and "20 invoices" sent at once). They make 20 PDFs each, which took 2 to 5 seconds here with other programs running, and the limit was 5.
- **Also checked:** `pnpm audit` finds no known vulnerabilities, GitHub has no open dependency or secret alerts, and gitleaks finds no secrets in the 167 commits it scanned.
- **No new packages and no database change.**
- **Tests:** 5,384 unit and database tests, 299 browser tests and 4 website speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and the website budget clean. The tests for the four gaps failed before their fix.
- **Not tested:** a real phone or tablet, Safari and Firefox. A receipt photo from a real iPhone still needs the owner (T50).
- **Still open, by design:** what waits for the first deploy: security pass 2, the nightly job on Hostinger, the first restore test (DB-4), measuring a PDF and uploading a 5 MB receipt there.
- **Approved by the owner** ("Approve Checkpoint G"), including the tighter limit on uploads. The approval covers phase 7 as built, not a deploy: the owner still decides when the first one happens.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that T52, the spec for insights (dashboard, reports and customer history), on the owner's word. The owner approves it before anything is built.

### T52: the spec for insights (approved 2026-12-26)
- **Asked:** "Start T52", after Checkpoint G's merge (PR #73).
- **Written:** [SPEC-insights](spec/SPEC-insights.md) for the dashboard (T53), the reports (T54) and the customer history (T55). No code yet, and nothing was installed.
- **Approved:** "Approve it", with the recommendation for each of the four open questions.
- **Decided:**
  - An invoice counts as income when it's paid, without VAT, as in the monthly overview. The word is Income everywhere, where app.md said revenue.
  - Open invoices age from their due date, in four groups: not due yet, 1–30, 31–60 and more than 60 days late. app.md had three groups and didn't say from when they count.
  - The dashboard also shows expenses waiting for approval, next to overdue invoices and leave.
  - The customer's history has one line for each quote, invoice, appointment and note, with where it stands now.
- **Also in the spec:**
  - Leave shows on the dashboard as a number only, without names or types, because sick leave is health data and the page is often open where others can see it.
  - Deleted customers are one line without a name in the reports.
  - An Employee's answers from the server have no figures, and in a customer's history nothing about quotes or invoices.
- **Found while writing: built like the other pages, the dashboard would miss app.md's 2.5 s.** On a first visit on simulated 4G, with an empty browser cache, the content of two existing pages showed after 3.3 to 3.5 s, and after 1.4 s on later visits. So T53 starts with a faster start for the whole app, in its own pull request. If 2.5 s can't be reached, the owner decides with the numbers.
- **What the approval covers:** the three pages, the changed way the app loads, and ranking customers by income for Owners and Managers. No GEN-2 item: no new data, no new right, and no change to sign-in, rate limits, uploads or the CSP. No new packages and no third-party service.
- **Sources:** WHK Controlling's guide to lists of open invoices, and Stripe's documentation for its ageing report, read on 2026-12-26 and linked in the spec.
- **Changed on approval:** app.md (§4, §5 and §13), SPEC-customers §10, and T52 to T55 in tasks/todo.md.
- **Fixed on the way: the demo invoices couldn't be created in one hour of the day.** GitHub's checks for the spec ran at 23:16 Swedish time and failed. The demo invoices go back in steps of 24 hours, and the clocks had changed between an invoice and its payment, so the payment landed on the next day and was refused. It happened between 22:00 and 23:00 UTC on 219 days of the year, for `pnpm db:seed` too. The mistake came with the payments (T45). The payment now takes the day it is at that moment. A test for two such moments failed before the fix.
- **Next:** T53, the dashboard, on the owner's word.

### T53, first part: a faster start for the whole app (2026-12-27)
- **Asked:** "Start T53", after T52's merge (PR #74). T53 comes in two pull requests, as SPEC-insights §7 has it. This is the first. The dashboard is the second.
- **What someone notices:** on a first visit over a slow phone network, something shows after 1.6 s instead of 2.7, and the task list after 2.3 to 2.4 s instead of 3.4 (English, 390 px, measured on this computer).
- **How:**
  - What the app needs to start is one file instead of 33. The waiting was mostly for the many files, not for their size.
  - A small script in the page asks who's signed in, and starts loading the texts, while the app's code is still on its way.
  - Only the texts of the language in use are loaded. The code that checks what's typed, and what the menus in the top bar hold, come later. A menu that's asked for too early opens when it arrives.
- **Decided while building** (SPEC-platform §8.7):
  - English is no longer loaded as a fallback for the other languages. A test keeps every language complete.
  - The first load may be 205 KB with gzip, in at most 6 scripts. It's 190.5 KB in 5 now, which leaves room for the dashboard.
- **A limit that was raised, for the owner to know:** the new speed test for the task list first had a limit of 2.5 s. One run took 2.77 s at 1440 px in Arabic, together with the website's speed tests. On its own the same test then took 2.3 to 2.4 s, three times. The limit is now 3 s for the task list. The dashboard's 2.5 s (app.md §12) hasn't changed, and it gets its own test in the second part.
- **No GEN-2 item, no new packages, no database change, and no change to the CSP.** The early request goes to a route that was there already, with the same checks. SPEC-platform §8.7 has its threat model.
- **Tests:** 5,426 unit and database tests and 304 browser tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and both size limits clean. `pnpm audit --prod` finds no known vulnerabilities.
  - Two more browser tests were written after that run. Both pass on their own.
  - Of the 6 speed tests, the 4 for the website passed. One of the 2 for the task list failed with the first limit, as above. With the new one both passed, three times.
- **Found by GitHub's checks, and fixed before merging: a press on the bell could get lost.** One browser test failed on its first try and passed on the second. When someone pressed a menu's button in the short moment between its code arriving and the menu being drawn, nothing opened. A new test that presses in exactly that moment failed before the fix, and passes now.
- **Not tested:** a real phone or tablet, Safari and Firefox, and the real server, which can send many files at once and may behave differently from the test server.

### T53, second part: the dashboard (2026-12-28)
- **Asked:** "Start T53" and "continue". The first part, the faster start, is merged (PR #75).
- **What it shows:** the page people start with now has what waits for them (overdue invoices, leave and expenses to decide on), their tasks due today or overdue, and today's appointments that aren't over yet. Owners and Managers also see this month's income and the open invoices. Every line leads to the page or list behind it.
- **An Employee's answer from the server has only their own day.** The figures aren't hidden by the page, they're never sent. Leave is only a number for everyone, so the page never says who is off or why.
- **The limit is reached, so there's nothing for the owner to decide:** on a first visit over a slow phone network, the figures show after 1.5 to 1.8 s (390 px, English) and 1.6 s (1440 px, Arabic), measured on this computer. app.md §12 asks for 2.5 s, and a test in CI now keeps it.
- **Decided while building** (SPEC-insights §4):
  - With no open invoices, the page says so instead of showing an amount of zero.
  - Open invoices leads to two lists, not due yet and overdue, because the invoice list keeps those apart.
  - A task shows its priority only when it's high or urgent.
- **Two problems the checks found before anything was committed:**
  - The first load grew to 207 KB, over its limit of 205. Showing an amount brought every rule of both countries along. Each country's currency is now in a file of its own, still inside `jurisdiction`, and the first load is 196.1 KB. The limit wasn't raised.
  - The public website broke, because something it loads later had moved into the app's file. The build now counts what the website loads later too.
- **The demo companies got five tasks.** Their Owners, and the German Manager, had none due today or overdue, so their dashboard would have shown an empty "My tasks". On weekends, and early in a month, they can still have no appointments or no income yet.
- **No GEN-2 item, no new packages, no database change, and no change to the CSP.** The threat model is SPEC-insights §12.
- **Tests:** 5,452 unit and database tests, 326 browser tests and 8 speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and both size limits clean. `pnpm audit --prod` finds no known vulnerabilities.
  - With 10,000 customers, 10,000 invoices and 20,000 appointments, and as many in another company, the dashboard's route answers within 300 ms (p95).
- **Not tested:** a real phone or tablet, Safari and Firefox, and the real server.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that T54, the reports, on the owner's word.

### T54: the reports (2026-12-28)
- **Asked:** "Start T54", after T53's merge (PR #76).
- **What it shows,** to Owners and Managers: the income of the last 12 months as a chart and a table, the ten customers with the most income this year with their share, and the open invoices by age. An Employee is told who may open the page, and the server sends them nothing.
- **The figures agree** with the monthly overview, the dashboard and the invoice list. They use the same rules, and tests compare them.
- **A deleted customer isn't named.** What they paid stays in the total, in one line for all deleted customers.
- **Decided while building** (SPEC-insights §5):
  - The age groups have two links under them, not due yet and overdue, instead of one for each group. The invoice list doesn't know the groups, so a link from "31–60 days late" would lead to more invoices than its number says.
  - A customer who brought in nothing, or got back more than they paid, is one of the "Other customers".
  - Until T55 a customer's name leads to their page, since the history isn't there yet.
- **A problem the browser tests found before anything was committed:** a customer's link covered the whole page, so a click anywhere on the chart opened that customer. It now covers only the customer's own row.
- **Each demo company got one more invoice,** more than 30 days late. Without it, only two of the four age groups had anything in them.
- **No GEN-2 item, no new packages, no database change, and no change to the CSP.** The threat model is SPEC-insights §12. COMPLIANCE.md now says what the invoices' amounts are added up for.
- **Tests:** 5,485 unit and database tests, 343 browser tests and 8 speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and both size limits clean. `pnpm audit --prod` finds no known vulnerabilities.
  - One database test failed in the full run and passed afterwards: it creates both demo companies, which takes 2.5 to 6.7 s on this computer, and it had the usual limit of 5 s. It now has 30 s, like the two tests beside it that do the same.
  - With 10,000 customers and 10,000 invoices, and as many in another company, the reports' route answers within 300 ms (p95).
- **Not tested:** a real phone or tablet, Safari and Firefox, and the real server.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that T55, the customer's history, on the owner's word.

### A right code or password was sometimes refused (2026-12-28)
- **Asked:** "Check the sign-in", after T54's merge (PR #77). In two of GitHub's runs a test had signed in with the right details, was turned away, and got in on the second try.
- **It was a fault in the app, not in the tests.** While one person's password was being reset, someone else's sign-in could be stopped, even in another company. The person then saw "sign in again" or an error, and had to try again. Nobody got in who shouldn't.
- **The cause:** some deletes passed over the rows of everyone who was signing in at that moment, and the database locks every row a delete passes over. Two people could then block each other, and the database stops one of the two.
- **What could set it off:** resetting a password or a member's two-step sign-in, deleting a person or a company, and two cleanups that ran now and then during sign-in. New sign-ups and reset links had the same kind of delete.
- **How sure this is:** both kinds of blocking were reproduced on this computer. For GitHub's own two runs it's the likely cause, since their logs didn't keep the server's error. The browser tests print those errors from now on.
- **The fix:** those deletes now touch only the rows they're meant to delete. SPEC-identity §8, "Other people's rows", has the detail and a rule for new code.
- **After the fix,** 2,758 sign-ins in a row went through, beside password resets, deletions and sign-ups running the whole time.
- **No GEN-2 item:** who can sign in, how, the limits, and how long data is kept are all the same. No new packages and no database change.
- **Tests:** 5,495 unit and database tests, 343 browser tests and 8 speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and both size limits clean. `pnpm audit --prod` finds no known vulnerabilities.
  - Ten of them are new. Eight failed before the fix.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that T55, the customer's history, on the owner's word.

### T55: the customer's history (2026-12-29)
- **Asked:** "Start T55", after the sign-in fix was merged (PR #78).
- **What it shows:** the customer's page has two tabs, **Notes** and **History**. The history is one timeline of quotes, invoices, appointments and notes, the newest first, 20 at a time, with what's coming up on top. An Employee sees the appointments and notes, and the server sends them nothing about the rest.
- **Decided while building** (SPEC-insights §6):
  - On a day with several documents, the one whose draft was started last comes first. So a quote, its invoice and the cancellation read in the right order.
  - An appointment moves to the timeline when it starts.
  - A note is cut after 200 characters, and its line leads to the whole note.
  - The names of customers in the reports now lead to the history.
- **No index was needed.** One page takes 10 ms (p95) for most customers, and 48 ms for one with 1,000 entries.
- **The website's text about the dashboard and the reports was checked** against what was built, and changed in all four languages. It said "revenue" where the app shows income, and it left out the expenses that wait. The picture beside it now shows three things that wait.
- **Every module in app.md §5 is built with this,** so the website no longer marks anything as "Being built".
- **Three more demo appointments,** so one customer in each demo company has a past one and one to come. Before, nobody had one from before this week.
- **No GEN-2 item, no new packages, no database change, and no change to the CSP.** The threat model is SPEC-insights §12. COMPLIANCE.md now says that notes and appointments show in the history.
- **Tests:** 5,547 unit and database tests, 361 browser tests and 8 speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and both size limits clean. `pnpm audit --prod` finds no known vulnerabilities.
  - The speed test for the task list took 3.1 s once, over its 3 s, while other programs kept this computer fully busy. On its own it took 2.3 s.
- **GitHub's run on `main` after the sign-in fix had failed,** and it was a slow machine, not the app. One request in the tenancy sweep ran out of its 5 s, while the whole sweep took 71 s instead of 16 to 35. The sweep's requests now have 30 s, and check the same as before.
- **Not tested:** a real phone or tablet, Safari and Firefox, and the real server.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that Checkpoint H, on the owner's word.

### A refused request could still be carried out (2026-12-29)
- **Found while checking T55's runs on GitHub:** the browser tests' log had one server error that should never happen. A page's route had run for a request the sign-in check hadn't let through. T55 (PR #79) was merged once the cause was known, since the fault is older and T55 doesn't make it worse.
- **It was a security fault in the app** (ADM-1, a Critical rule). A refusal waits a few milliseconds while it's written to the security log. If the caller hung up in that time, the app went on and did what it had just refused.
- **What it allowed:** someone signed in could do what their role doesn't allow, in their own company. A test deleted a project as an Employee. Other companies' data stayed out of reach, and someone signed out got an error.
- **Nothing was exposed:** no version with accounts has been deployed.
- **The fix:** the access check now lets a request go on only when it has passed. SPEC-platform §5.2 has a rule for new checks, and security_Rules.md lists the finding under "Between passes".
- **Also fixed:** the browser test of a company's deletion failed now and then, because it looked at the page a moment too early.
- **No GEN-2 item:** who may do what is the same. No new packages and no database change.
- **Tests:** 5,551 unit and database tests, 361 browser tests and 8 speed tests pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and both size limits clean. `pnpm audit --prod` finds no known vulnerabilities.
  - Four of them are new. All four failed before the fix.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that Checkpoint H, on the owner's word.

### Checkpoint H: insights (approved 2026-12-30)
- **Asked:** "Start Checkpoint H", after the fix for refused requests was merged (PR #80).
- **What it covers:** T52 to T55, merged as PRs #74 to #77 and #79: the dashboard, the reports, the customer's history and the faster start. Also the two fixes found on the way: sign-in (PR #78) and refused requests (PR #80).
- **How it was checked:**
  - Each abuse in the threat model (SPEC-insights §12) was matched to the test that proves it.
  - **The figures were worked out a second time,** by separate code on random data: 8 rounds for Swedish and German companies, 420 invoices each, at moments that are easy to get wrong, such as New Year's midnight, both clock changes and 29 February. The dashboard, the reports, the monthly overview, the invoice list and every customer's history agree.
  - **The app was walked through as Owner, Manager and Employee:** 776 page views in the two demo companies, with all four languages, at 1440 and 360 px. The six pages reached only through a menu or a button came after, as the Owner. No failed request, no console error and no accessibility violation (axe, WCAG 2.2 AA).
- **Found and fixed: two faults, both older than phase 8.**
  - **Settings was still an empty page** that said "Coming in a later step", though its three pages were built long ago. They could be reached from the account menu only. It now leads to company details, members and the security log (SPEC-company §10). It was the last page of that kind, so the "later step" page is gone.
  - **The Swedish staff privacy notice was 29 px too wide on a phone.** One long word in its title pushed the page out. The word now breaks at a hyphen, and any other long word breaks instead of widening the page.
- **One open point: a moderate advisory in `minimatch`,** which comes with `@fastify/static`. It was published on 2026-12-30. The app never runs the code in question, so it holds nothing up. The fixed version brings in a package the project doesn't have, so updating is the owner's decision. It has a review date in security_Rules.md, "Between passes".
- **No GEN-2 item, no new packages, no database change, and no change on the server.**
- **Tests:** 5,551 unit and database tests, 367 browser tests and 8 speed tests in the browser pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and both size limits clean. GitHub has no open dependency or secret alerts, and gitleaks finds nothing in the whole history.
  - Six browser tests are new. Five of them failed before the fixes. The sixth, the German notice, passed before too.
  - **The database's speed tests failed now and then this time, because of this computer.** Other programs kept its processor at up to 100%. A request that takes 4 ms alone then took up to 147. Each test that failed has passed since, and the search that failed twice normally takes 40 to 60 ms, against a limit of 300.
  - One of them ran out of Vitest's 5 seconds before its own limit was checked. All eight files now have 30 seconds to finish. The 300 ms limit is the same.
- **Not tested:** a real phone or tablet, Safari and Firefox, and the real server.
- **Approved by the owner** ("Approve Checkpoint H"). The approval covers phase 8 as built, not a deploy, and not the update of `minimatch`, which the owner still decides.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that phase 9 (launch), on the owner's word.

### T24d: the demo company (built 2026-12-30)
- **Asked:** "Start T24d", after Checkpoint H was approved and merged (PR #81). It's the first task of phase 9.
- **What a visitor gets:** **Try the demo** on the website leads to `/demo`. It says what the demo is and asks for Sweden or Germany. One click later they're in a company of their own as its Owner, with no sign-up, and it's deleted after 2 hours. A banner on every page says when.
- **Built to the design approved on 2026-12-14** (SPEC-website §9, option B), with its AUTH-4 exception and its limits: 3 an hour per IP, and 50 at once. Each abuse in the threat model has its test. What was built is in §9.6.
- **Four things the approved design didn't spell out:**
  - **The demo stops where the app asks for a fresh code:** cancelling an issued invoice, bank details, the country, roles, exports and deletions. The exception covers signing in without a code, not acting without one (ADM-2). The page says so. Letting the demo do these too would be a new GEN-2 decision for the owner.
  - **A demo closed after 15 idle minutes can't be opened again,** because there's nothing to sign in with. The visitor starts a new one.
  - **The nightly backups leave demo companies out,** so that "deleted after 2 hours" is true.
  - **ERP System's own privacy notice** has a section on the demo, in four languages.
- **One old fault fixed on the way:** the buttons at the end of the website weren't centred on a wide screen.
- **For the first deploy:** the clean-up needs a second cron job in hPanel, every 10 minutes (SPEC-privacy §11, step 5). Until it exists, the nightly job deletes the demos. A demo closes after its 2 hours either way.
- **No new packages.** One database change: the column `companies.is_demo`.
- **Tests:** 5,612 unit and database tests, 376 browser tests and 8 speed tests in the browser pass, with lint, formatting, the type check, knip, full coverage of `jurisdiction`, the bundle secrets check and both size limits clean.
  - Three of the speed tests failed in the first two rounds, a different one or two each time, while other programs kept this computer busy. Repeated at a quieter moment, each took well under its limit, twice in a row: the dashboard 1.5 s of 2.5, the tasks 2.2 s of 3.
  - One unit test of the limiter failed once, during a run with other work going on. It has passed since, alone and in the full run.
- **Two new advisories in `glob`,** both moderate, found by `pnpm audit --prod`. The app never runs the code in question. They're in security_Rules.md, "Between passes", next to `minimatch`, which still waits for the owner's decision.
- **Not tested:** a real phone or tablet, Safari and Firefox, and the real server.
- **Next:** a pull request with Auto-fix on, merged once its checks are green. After that T56 (performance and accessibility), on the owner's word.
