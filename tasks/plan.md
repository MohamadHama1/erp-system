# Implementation Plan: ERP System — V1

- **Source spec:** [app.md](../app.md) (approved 2026-11-28)
- **Rules:** [security_Rules.md](../security_Rules.md)
- **Tasks:** tracked in [todo.md](todo.md)
- **Status:** approved by the owner on 2026-11-28. The change to a multi-company service (Phases 3, 3b and 10, and Open questions 3–7 as recommended) was approved on 2026-11-29.

## Overview

V1 is built in 10 phases that follow the module build order in app.md §4, with a public website (Phase 3b) after identity. After V1, Phase 10 turns it into a paid service: subscriptions in Stripe's test mode and a subdomain per company. Each phase ends with a checkpoint, and four of them include a full security test pass (app.md §10).

Each module starts with its own spec (`spec/SPEC-<module-id>.md`), which the owner approves. Its tasks are then built as thin vertical slices: database, API, UI and tests together. The app stays working after every task.

**How detailed the tasks are:** tasks for phases 0–2 (setup, platform, jurisdiction) are written out in full now. Tasks for later phases are listed with headline acceptance criteria and get filled in when their module spec is approved, because that spec can still change the details.

## Architecture decisions

These come from app.md §6, with the reasons behind them.

1. **Single-page app + API in one Node.js process.**
   - Fastify serves the built React app and `/api/*`.
   - One Hostinger Node.js app, one deploy.
   - The browser-to-server boundary is explicit, and the CSP needs no inline scripts.
2. **MariaDB + Drizzle.**
   - Typed, parameterized queries.
   - Migrations are files in Git and never edited once applied.
   - Local development uses MariaDB so it matches Hostinger.
3. **All country rules live in `jurisdiction`.**
   - Pure functions with no database access and 100% branch coverage.
   - Every value links to its official source.
   - Other modules ask `jurisdiction` instead of checking the country themselves.
4. **Money is stored as integer minor units with a currency code.**
   - VAT and totals are calculated only on the server, by `jurisdiction`.
5. **Rate-limit counters and sessions live in the database, not in memory.**
   - Hostinger may run more than one process (RATE-1).
6. **Background work runs as cron job scripts, not long requests.**
   - Covers backups, retention, overdue invoices and alerts.
   - Respects the 120 s request limit.
7. **Hosting is tested first.**
   - A hello-world app is deployed by archive upload in T05, before any feature exists.
   - It shows whether uploads survive a redeploy, whether source files are reachable, and how much memory the app has.
8. **Development email goes to Mailpit,** a free local mail catcher, so no real emails are sent while building.
9. **Seed data grows with the app.**
   - Every module adds fictional demo data for an SE company and a DE company.
   - `pnpm db:seed` always produces a full demo.
10. **Many companies share one installation** (changed 2026-11-29, owner's request, for a CV that shows a complete service).
    - Each company is a workspace with its own address.
    - All company data is scoped by `company_id` on the server, through one scoped data layer, and proven by cross-company tests (TEN-1).
    - One tenant resolver finds the workspace from the path now (`/c/<workspace>`), and from the subdomain later.
    - Paid plans and subdomains come after V1 (Phase 10). Payments use Stripe's test mode, so no real money moves.

## Phases and tasks

The full task details are in [todo.md](todo.md).

### Phase 0: Setup
- T01 Install dev tools (Node 24, pnpm, MariaDB, gitleaks, Mailpit)
- T02 Repository and quality tooling (Git, TypeScript, ESLint, Prettier, Vitest, gitleaks hook)

### Phase 1: platform (`spec/SPEC-platform.md` first)
- T03 Write and approve `spec/SPEC-platform.md`
- T04 Hello-world slice: Fastify serves the React page and `/api/health`
- T05 **Hosting spike** on Hostinger (owner approves the deploy)
- T06 Security baseline: headers, CORS off, body limit, generic errors, env check, logger
- T07 Database layer: MariaDB, Drizzle, migrations, test database, least-privilege users
- T08 Rate limiting and CSRF, with counters in the database
- T09 Design direction with Impeccable (DESIGN.md)
- T10 App shell: layout, navigation, theme, i18n EN/SV/DE/AR with RTL
- T11 CI on GitHub Actions and Git-based deploy

**Checkpoint A:** platform done.

### Phase 2: jurisdiction (can run alongside Phase 1)
- T12 Write and approve `spec/SPEC-jurisdiction.md`
- T13 Country interface, money and VAT math
- T14 ID and bank validators
- T15 Public holidays (SE national, DE per state)
- T16 Invoice rules, exemption notes, leave minimums, retention periods

**Checkpoint B:** jurisdiction done.

### Phase 3: identity and companies
- T17 Spec, including the tenancy model, the sign-in flow and the TEN-1 rule
- T18 Company sign-up (replaces the setup wizard)
- T18a Tenant isolation: a scoped data layer and cross-company tests
- T19 Sign-in: workspace, then the employee's own login; sessions
- T20 TOTP 2FA and backup codes
- T21 Email and invitations: the Owner creates employee accounts with roles
- T22 Password reset
- T23 Roles and permissions guard
- T24 Security log and alerts

**Checkpoint C and security pass 1.**

### Phase 3b: the public website
- T24a Spec and design: a bold, animated landing page with Log in and Create your company in the header and hero. Approved 2026-12-14 (`spec/SPEC-website.md`): one continuous 3D world, designed with the scroll-craft skill and reviewed in a browser prototype instead of Figma
- T24b Build it: CSP-safe, reduced-motion fallbacks, four languages with RTL, a performance budget
- T24c End-to-end: website → sign-up → 2FA → dashboard, and website → workspace → employee login

**Checkpoint C2.**

### Phase 4: privacy, notifications, company
- T25 Specs for these three modules
- T26 Notifications
- T27 Company profile per country, with logo upload
- T28 Export and deletion framework
- T29 Legal pages per country
- T30 Backups and retention jobs

**Checkpoint D.**

### Phase 5: customers, staff
- T31 Specs
- T32 Customers list and records
- T33 Customer notes
- T34 Employee profiles
- T35 Leave requests and approval
- T36 Leave balance and holidays

**Checkpoint E.**

### Phase 6: tasks, sales
- T37 Specs
- T38 Projects
- T39 Task list
- T40 Kanban
- T41 Comments
- T42 Quotes
- T43 Invoices and numbering
- T44 PDF
- T45 Payments, overdue invoices and cancellation invoices

**Checkpoint F.**

### Phase 7: calendar, finance
- T46 Specs
- T47 Appointments
- T48 Day and week views
- T49 Staff view
- T50 Expenses and receipts
- T51 Monthly overview

**Checkpoint G and security pass 3.** Security pass 2 runs before the first deploy of real features, which happens at Checkpoint C or D, whichever comes first.

### Phase 8: insights
- T52 Spec
- T53 Dashboard
- T54 Reports
- T55 Customer history

**Checkpoint H.**

### Phase 9: launch
- T24d The demo company: a throw-away copy of a demo company for each visitor (SPEC-website §9, approved 2026-12-14)
- T56 Performance and accessibility pass
- T57 Security pass 4 (full review)
- T58 Demo polish and README for the CV
- T59 Production launch (owner approves)

**Checkpoint: V1 done.**

### Phase 10: the paid service (after V1)
- T60 Spec: plans, trial, payment and suspension rules (Stripe, test mode)
- T61 Operator console: companies, plans, suspend and reactivate, never a company's own data
- T62 Subscriptions with Stripe Checkout and signed webhooks
- T63 Spike: subdomains on Hostinger (free locally on `*.localhost`; a public one needs a domain)
- T64 A subdomain per company
- T65 Security pass 5: tenancy, billing, operator console, subdomains

**Checkpoint: the paid service.**

## Checkpoints

Every checkpoint covers:
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm build` all pass
- [ ] The phase's acceptance criteria from app.md §5 are met
- [ ] The security rules touched in the phase meet their Done when lines
- [ ] chat.md has an entry for the phase
- [ ] The owner reviews the result before the next phase starts

## Parallel work

- **Phase 2 (`jurisdiction`)** has no dependencies. It can run in its own session alongside Phase 1, as long as it touches only `src/shared/jurisdiction/` and its spec.
- **Within a phase,** the modules listed together (e.g. `customers` and `staff`) touch different folders, so they can be built in parallel once their specs are approved.
- **Must be sequential:**
  - database migrations (one writer at a time)
  - the identity tasks (each one builds on the last)
  - every deploy

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Hostinger wipes uploaded files on redeploy, or exposes source files | High | Tested in T05 before any feature exists. Fallback: a storage folder outside the deploy path, or a free object store (needs approval, GEN-2). |
| Hostinger's memory or process limits are too tight for Fastify plus PDF generation | Medium | Measured in T05 and T44. Keep dependencies lean. |
| Better Auth doesn't fit every rule (Argon2id, `__Host-` cookie, forced 2FA) | Medium | Checked against its docs in T17. Fill gaps with small custom code or record them as exceptions. |
| Tax-rule mistakes in two countries | Medium | `jurisdiction` with official sources linked per value, 100% branch coverage, and sample invoices checked against Skatteverket and § 14 UStG |
| Scope creep across 13 modules | Medium | Approved module specs only. New ideas go to app.md §13. |
| Mailpit, MariaDB or Node 24 can't be installed on this PC | Low | Use the portable versions, or Docker (also free) as a fallback |
| One company sees another company's data | Critical | Tenancy designed in T17, before any login. One scoped data layer. A cross-company test sweep (T18a) that grows with every module. Security pass 5. |
| The website's heavy animation hurts speed, accessibility or the CSP | Medium | A performance budget in CI. A full reduced-motion version. Free, CSP-safe libraries only. Heavy scenes load only when they come into view. |
| Subdomains need a paid domain, and Hostinger may not support wildcard subdomains | Medium | Spike T63 before T64. Workspace addresses (`/c/<workspace>`) work without one. Subdomains are shown for free on `*.localhost`. |

## Open questions

1. **GitHub repo: public or private?** Answered: public (T11).
2. **Repo licence:** Answered: no licence.
3. **How sign-in works (needed by T17).** Recommended: **workspace first, then the employee's own login**, like Slack.
   - Step 1: the visitor enters the company's workspace address. "Forgot it?" emails them their workspaces.
   - Step 2: the employee signs in with their own email, password and 2FA.
   - There's no separate company password: a shared password can't be traced to a person, and it can't have 2FA, which SOC 2 and ISO 27001 expect. The company's Owner is just the employee with the Owner role.
   - With subdomains (T64), step 1 happens by itself.
4. **Workspace address until subdomains (needed by T17).** Recommended: `/c/<workspace>` on the current domain. It's free and works on Hostinger today.
5. **Payments (needed by T60).** Recommended: **Stripe test mode only.** The full flow works with test cards and no real money, which suits a CV. Taking real money would need a registered business, VAT handling, terms of service, and Stripe's fees.
6. **A domain for subdomains (needed by T63).** A public `<workspace>.<domain>` needs a domain of our own, which costs money (roughly €10–15 a year), against the free-only rule. Alternative: show subdomains locally on `*.localhost` for free, and keep `/c/<workspace>` on the live site.
7. **Website languages (needed by T24a).** Answered 2026-12-14: all four, with Arabic mirrored, like the app (SPEC-website).
