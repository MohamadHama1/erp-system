# Implementation Plan: ERP System — V1

- **Source spec:** [app.md](../app.md) (approved 2026-11-28)
- **Rules:** [security_Rules.md](../security_Rules.md)
- **Tasks:** tracked in [todo.md](todo.md)
- **Status:** draft, waiting for the owner's approval. No code until it's approved.

## Overview

V1 is built in 10 phases that follow the module build order in app.md §4. Each phase ends with a checkpoint, and four of them include a full security test pass (app.md §10).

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

### Phase 3: identity
- T17 Spec
- T18 Setup wizard and first Owner
- T19 Login and sessions
- T20 TOTP 2FA and backup codes
- T21 Email sending and invitations
- T22 Password reset
- T23 Roles and permissions guard
- T24 Security log and alerts

**Checkpoint C and security pass 1.**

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
- T56 Performance and accessibility pass
- T57 Security pass 4 (full review)
- T58 Demo polish and README for the CV
- T59 Production launch (owner approves)

**Checkpoint: V1 done.**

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

## Open questions

1. **GitHub repo: public or private?** Public shows the code on your CV and gets free secret scanning. Private keeps it hidden until you're ready. Needed by T11.
2. **Repo licence:** MIT is common for portfolio projects. Needed by T11, and it's your choice.
