# App Spec: ERP System — V1 (MVP)

**Status: approved by the owner on 2026-11-28.** The answers to the open questions are folded in (see §16). Next step: the task plan in `tasks/plan.md`.

- **Related files:**
  - [security_Rules.md](security_Rules.md): binding security rules
  - [CLAUDE.md](CLAUDE.md): how sessions work here
  - [chat.md](chat.md): log of decisions
- **Workflow (Addy Osmani's agent-skills):** spec-driven-development → planning-and-task-breakdown → incremental-implementation and test-driven-development → code-review-and-quality → shipping-and-launch.
- **Last updated:** 2026-11-28

---

## 1. Objective

An ERP web app where a small business runs its daily work: tasks, customers, quotes and invoices, expenses, appointments, staff and leave. It follows either **Swedish or German** business rules, chosen per company. The interface is in **English, Swedish, German and Arabic** and works on phone and desktop.

It's a **personal portfolio project for the owner's CV**, so it uses only free tools and fictional demo data. It's still built to production standards (security rules, tests, compliance controls), because showing those standards is the point.

**Who uses it:** the company's staff, in three roles (Owner, Manager, Employee). Customers don't log in to V1.

**V1 is a success when** someone can run a normal week for a Swedish or a German company in the app:
- write a quote and turn it into a legally correct invoice PDF
- see which invoices are paid and which are overdue
- log expenses with receipt photos and see profit per month
- schedule appointments per staff member
- assign tasks
- approve leave

All of this works in any of the four languages, on a phone or a laptop.

### User stories

- **Owner:** "I set up my company once, including its country. Then I see today's work, money in and out, and anything that needs me, on one screen."
- **Manager:** "I plan my team's tasks and appointments, write quotes and invoices, and approve leave."
- **Employee:** "I see my tasks and appointments, add customer notes, submit expenses and ask for time off from my phone."

---

## 2. Assumptions

1. **Many companies per installation** (changed 2026-11-29 at the owner's request, so the CV shows a complete service).
   - Each company signs up for its own workspace, and every table carries a `company_id` that the server enforces (TEN-1).
   - Companies pay for their accounts and get their own subdomain after V1 (`billing`), with payments in Stripe's test mode.
2. **Only staff log in.** Customers appear in the app as records, not as users.
3. **Country is a company setting: Sweden (SE) or Germany (DE).** It's chosen in the setup wizard and can only change until the company has its first quote, invoice or expense, drafts included (changed 2026-12-20 and 2026-12-25, SPEC-company §7). The country decides:

| | Sweden | Germany |
|---|---|---|
| Currency | SEK | EUR |
| Time zone | Europe/Stockholm | Europe/Berlin |
| VAT rates | 25%, 12%, 6%, 0% | 19%, 7%, 0% |
| Small-business VAT exemption | Momsbefrielse (turnover up to the legal limit) | Kleinunternehmer (§ 19 UStG) |
| Company IDs | Organisationsnummer, momsregistreringsnummer, F-skatt | Steuernummer, USt-IdNr. |
| Payment details | Bankgiro / Plusgiro, IBAN | IBAN, BIC |
| Invoice law | Mervärdesskattelagen | § 14 UStG |
| Bookkeeping rules | Bokföringslagen | GoBD |
| Record retention | 7 years | 8–10 years, depending on the document |
| Public holidays | National, including the de-facto days off (Midsommarafton, Julafton, Nyårsafton) | Per federal state |
| Minimum annual leave | 25 days | 20 days (5-day week) |
| Staff privacy notice (SPEC-privacy §8.2) | Integritetspolicy | Datenschutzerklärung. No Impressum per company: companies have no public page in V1 (2026-12-20) |

   Each value is checked against an official source (Skatteverket, Bolagsverket, German federal law) in the module spec that uses it.

4. **Languages:**
   - Interface in EN, SV, DE and AR. Arabic mirrors the whole layout right-to-left and uses Western digits (0–9).
   - Invoice PDFs in EN, SV or DE.
   - Arabic PDFs are deferred, because Arabic text in PDFs needs special shaping support.
5. **Hosting:** Hostinger Business/Unlimited, which runs Node.js on shared hosting with a MySQL/MariaDB database. Each request has a 120-second limit, and there's no long-running worker.
6. **Browsers:** the current and previous version of Chrome, Edge, Firefox and Safari. Phones from 360 px wide. No offline mode.
7. **Not certified accounting software.** The finance screens show an overview (cash basis).
8. **Free only.** Every tool and library is free and open source with no paid tier needed. The only cost is the Hostinger plan the owner already has.
9. **Fictional data only.** Seed scripts create demo companies for both countries. Real personal data is never used.

---

## 3. Changes to the original feature list

**Moved into V1 because [security_Rules.md](security_Rules.md) requires them:**
- **Two-factor authentication** (➕ → ⭐). AUTH-4 requires MFA for staff and admin accounts, which covers every role here.
- **Security log** (the security part of ➕ Audit log → ⭐). LOG-1 requires logging logins, role changes and admin actions. The full history of who changed which field stays in phase 2.

**Moved into V1 by the owner's decision:**
- **Issued invoices are locked, and mistakes are corrected with a cancellation invoice.** Germany's GoBD and Sweden's Bokföringslagen both expect this.

**Added by the owner's decision:**
- **Sweden and Germany country rules**, switchable per company (see §2).
- **Swedish interface language.**

**Clarified:**
- **Customer history "messages":** V1 has no messaging, so the history shows quotes, invoices, appointments and notes.
- **Account and customer deletion:** invoices must be kept by law (7–10 years depending on country and document). Deleting a person erases their personal data everywhere else and anonymises them in records that must be kept (GDPR Art. 17(3)(b)).
- **Sick leave** reveals health data (GDPR Art. 9). The app stores the dates and the type of leave, with the type encrypted (DB-3), and never asks for a reason, a diagnosis or a certificate. Only the employee, their manager and the Owners see the type of leave. Colleagues see "Absent" for every type, so the word itself doesn't give an illness away (SPEC-staff §5 and §6, approved 2026-12-22).

---

## 4. Capability map

Each module gets its own spec in `spec/SPEC-<module-id>.md` before it's built. Module ids are fixed once and never renamed.

| Module id | What it covers | Depends on |
|---|---|---|
| `platform` | App shell, EN/SV/DE/AR with RTL, dark mode, responsive layout, security middleware (headers, CSRF, rate limits, env check, errors, logging), CI, deploy pipeline | none |
| `jurisdiction` | Country rules for SE and DE as pure, fully tested code: currency, VAT rates, small-business exemption, ID validation (org. number, VAT IDs, IBAN, Bankgiro), required invoice fields, holidays, leave minimums, retention periods, legal page templates | none |
| `identity` | Companies as workspaces (tenancy and isolation), company sign-up, sign-in (workspace, then the employee's own login with 2FA), invitations, sessions, password reset, roles and permissions, security log | platform |
| `website` | The public landing page: the services, sign-in and sign-up actions, legal links. The demo company (T24d) comes before launch, once the modules it copies exist. | identity |
| `privacy` | Legal pages, data export, deletion and anonymisation, backups, retention jobs. Each later module plugs its own data in. | identity, jurisdiction |
| `notifications` | In-app notifications (bell, unread count, mark as read) | identity |
| `company` | Company profile and country, IDs, bank details, small-business exemption, F-skatt, invoice settings, federal state (DE) | identity, jurisdiction |
| `customers` | Customer list, contact info, notes, tags, archive | identity, jurisdiction |
| `staff` | Employee profiles, leave requests and approval, leave balance | identity, company, notifications |
| `tasks` | Projects, tasks, list and kanban views, comments | identity, customers, notifications |
| `sales` | Quotes → invoices, PDF, numbering, VAT per country, exemption notes, payment status, overdue, locking, cancellation invoices | company, customers, notifications |
| `calendar` | Appointments with day, week and staff views, conflict warnings, approved leave shown | identity, customers, staff |
| `finance` | Expenses with receipt upload, income vs. expenses, profit per month | company, sales |
| `insights` | Dashboard home, income chart, top customers, open invoices by age, customer history | tasks, sales, finance, calendar, customers, notifications |
| `billing` | After V1: plans, subscriptions in Stripe's test mode, the operator console, a subdomain per company | identity, company |

**Build order:**
```
platform, jurisdiction → identity → website → privacy, notifications, company
        → customers, staff → tasks, sales → calendar, finance → insights
        → launch (full security review, deploy) → billing (the paid service)
```

Arrows go one way only. `jurisdiction` has no dependencies and no database access, so each country's rules can be tested on their own. `insights` is read-only and comes last, so customer history doesn't create a loop with `customers`.

---

## 5. V1 scope and acceptance criteria per module

These are the headline criteria. Each module's own spec adds detail before it's built.

### platform
- [ ] The interface switches between EN, SV, DE and AR, and the choice is saved per user. AR mirrors the whole layout right-to-left. Numbers, dates and currency follow the chosen language.
- [ ] Light, dark and system theme, saved per user.
- [ ] Five switchable designs (Soft, Classic, Violet, Workspace and Sky), each in light and dark. Each user picks one, saved per user, and the Owner sets the company default.
- [ ] Every screen is usable from 360 px phones up to wide desktops.
- [ ] Every response carries the headers, CSRF protection, rate limits and generic errors from [security_Rules.md](security_Rules.md) (HDR, SES-3, RATE, SEC).
- [ ] CI checks every push (types, lint, tests, audit, secret scan, build), and the app deploys to the Hostinger target from a Git branch.

### jurisdiction
- [x] One rule pack per country (SE, DE) behind a single interface, so adding a country means adding one pack.
- [x] **VAT:** per-country rates and the rounding rule (per rate on the net sum, half-up to the smallest currency unit).
- [x] **Validation:**
  - Swedish organisationsnummer (Luhn check)
  - Swedish VAT number (`SE` + org. number + `01`)
  - German USt-IdNr. (format check)
  - IBAN (checksum)
  - Bankgiro (check digit)
- [x] **Required invoice fields** per country, each linked to its legal source.
- [x] **Exemption notes:** the Swedish momsbefrielse and German § 19 UStG notes, with exact wording taken from official sources.
- [x] **Public holidays:** Swedish national days, including the de-facto days off, and German days per federal state, for any year. Easter-based dates are calculated, not hardcoded.
- [x] **100% branch coverage.** This module is pure functions only.

### identity
- [x] Anyone can create a company from the website. Sign-up creates the company's workspace (name, workspace address, country) and its Owner account. The postal address is part of the `company` profile.
- [x] One company never sees or changes another company's data, through any route (TEN-1, cross-company tests).
- [x] Sign-in goes workspace first, then the employee's own email, password and 2FA. There are no shared company passwords.
- [x] The Owner gives employees their accounts by email invitation, with a role and its permissions. Invite links expire after 7 days and work once.
- [x] Login takes email, password and a TOTP code for every role, with one-time backup codes (AUTH-1…5).
- [x] Password reset by email follows AUTH-6.
- [x] Roles and permissions follow the matrix below and are checked on the server for every request (ADM-1…3).
- [x] The Owner can view the security log (LOG-1).

**Permission matrix (approved):**

| Area | Owner | Manager | Employee |
|---|---|---|---|
| Company settings, users and roles | full | none | none |
| Customers | full | full | view (without the VAT ID), add notes |
| Projects and tasks | all | all | see and change own tasks and those in projects they belong to. They don't create or change projects |
| Quotes and invoices | full | create, send, mark paid | none |
| Cancel an issued invoice | yes | no | no |
| Expenses | all, approve all | all, approve all except what they paid themselves | submit and view own |
| Finance overview and reports | yes | yes | no |
| Calendar | full | full | view all, edit appointments where they're the only person |
| Employee profiles | view and edit all | view their team, edit own phone number | view own, edit own phone number |
| Leave | approve anyone | approve their team | request own |
| Security log, data export, deletion | yes | no | no |

### website
*From spec/SPEC-website.md §14, approved 2026-12-14.*
- [x] `/` shows the website, with **Log in** and **Create your company** in the header and the hero (T24b).
- [x] One section per module, the two countries with live facts, the four languages with Arabic mirrored, the security work, and a footer with the legal links (T24b).
- [x] Every fact comes from the code, and the truth tests pass (T24b).
- [x] WCAG 2.2 AA, with a calm version under reduced motion (T24b).
- [x] Largest contentful paint within 2.5 s on Slow 4G, layout shift at most 0.01, and the size budgets met (T24b).
- [x] The app's CSP unchanged, with no violations (T24b).
- [x] The full journey works end to end: website, sign-up, 2FA and the dashboard, then Log in, the workspace and an employee's sign-in (T24c).
- [ ] A visitor can try a throw-away demo company for each country, deleted after 2 hours (T24d).

### privacy
- [x] **Legal pages** (changed 2026-12-20, SPEC-privacy §8, built in T29): ERP System's own privacy notice, imprint and terms, in four languages, linked from the website's footer. Each company's privacy notice for its staff follows its country, in the country's language and English, filled from company data.
- [x] The Owner can export all data about one customer, one employee, or the whole company as a ZIP of JSON and CSV files (GDPR Art. 15 and 20).
- [x] The Owner can delete a customer or employee after re-authenticating. Personal data is erased, and records that must be kept are anonymised and kept for the country's retention period (DB-5). An issued invoice and an accepted quote are kept exactly as they are, buyer included, because the law wants the whole document; only their link to the customer goes. (Built in T28, T32, T42 and T43)
- [x] The Owner can delete the company after the export step and re-authenticating. Every member is told, and its address is reserved for 90 days (added 2026-12-20, built in T28).
- [ ] A nightly database dump and a copy of uploaded files are kept for 30 days outside the web folder, alongside Hostinger's own backups. One restore has been tested (DB-4). (Built in T30; open until a real nightly backup has been restored.)
- [x] A daily job deletes data past its retention period, for example security logs after 90 days (LOG-4). (Built in T30)

### notifications
- [x] A bell shows the unread count. The list opens the related item, and items can be marked as read one at a time or all at once.
- [x] Event: someone you invited joined (added 2026-12-20, built in T26).
- [x] Events: leave waiting for you, leave approved or rejected, leave cancelled. (T35)
- [x] Events: task assigned to you, comment on a task you have or created. (T39, T41)
- [x] Event: invoice overdue. (T45)
- [x] The app checks for new notifications every 60 seconds. There are no websockets on shared hosting.
- [x] Checking doesn't keep a session alive, and nobody sees a notification about an item they can't open.

### company
- [x] **Basics:** the Owner edits company name, logo, address and default payment terms (14 days unless changed).
- [x] **Sweden:** org. number, VAT number, F-skatt yes/no (printed on invoices as "Godkänd för F-skatt"), Bankgiro or Plusgiro, IBAN, and momsbefrielse on or off.
- [x] **Germany:** Steuernummer and/or USt-IdNr., IBAN and BIC, Kleinunternehmer on or off, and federal state. A GmbH or UG adds its register details (§ 35a GmbHG).
- [x] **Number formats:** invoice and quote numbers default by country (SE `F-{YYYY}-{0001}` / `O-…`, DE `RE-{YYYY}-{0001}` / `AN-…`).
- [x] **Validation:** every ID and bank field is checked by `jurisdiction`.
- [x] These details appear on every quote and invoice. (T43, T44)
- [x] ID numbers and bank details are encrypted at rest, and bank details change only with a fresh 2FA code and an email to every Owner.

### customers
- [x] List with search, tag filter and sorting. Customers can be a person or a company, with contact details, address and VAT ID (any EU country's format; Employees don't see it).
- [x] Notes record their author and time. Authors change and delete their own; Owners and Managers can delete anyone's. Tags are free text.
- [x] Customers are archived instead of deleted. Real deletion goes through `privacy`. (The list and archiving were built in T32, the notes in T33)

### staff
- [x] Employee profile with name, email, phone, position, start date, annual leave days (defaults to the country minimum) and manager. Nothing else is collected (DB-5). (T34)
- [x] An employee requests leave by type (vacation, special, unpaid), with dates (half days allowed) and an optional comment. The request is pending, then approved, rejected or cancelled. Sick leave is reported with dates only and recorded at once. (T35)
- [x] The manager approves their team's requests, and the Owner approves managers' requests. An Owner's own leave is approved at once. Both sides get notified. (T35)
- [x] Leave balance counts working days only: weekends and the company's public holidays don't count. (T36)
- [x] Approved leave shows in the calendar as "Absent", whatever its type (see §3). (T47, T49)

### tasks
- [x] Projects have a name, description, optional customer, members, and a status (active, done or archived). Owners and Managers create and manage them. (T38, T39)
- [x] Tasks have a title, description, optional project, assignee, due date, priority (low, normal, high, urgent), status (to do, in progress, done) and comments. (T39, T41)
- [x] The list view filters by assignee, project, status and due date. The kanban board moves tasks between status columns by drag and drop, with a keyboard and a menu alternative. Cards sort by due date and priority. (T39, T40)
- [x] An Employee sees and changes the tasks assigned to them and every task in their projects, and no others. (T38 to T41)
- [x] Assigning a task or commenting on one sends a notification. (T39, T41)

### sales
- [x] **Quotes:** a customer, line items (description, quantity, unit, net unit price, VAT rate from the company's country) and a valid-until date. Status is draft, sent, accepted, rejected or expired. (T42)
- [x] An accepted quote converts to an invoice with the same lines. (T43)
- [x] **Invoice numbers** follow the company format and have no gaps. A number is assigned only when the invoice is issued. (T43)
- [x] **Required fields:** an invoice can't be issued while any field the country requires is missing, and the app lists what's missing. (T43)
- [x] **VAT rates** follow the day of supply, which every invoice states. For a customer in another country, the app explains the risk and asks for a confirmation. (T43)
- [x] **Small-business exemption:** no VAT lines, and the invoice carries the country's legal note. (T43, T44)
- [x] **Totals:** the server calculates all totals in integer minor units (öre / cent) using `jurisdiction` (INP-4). (T42, T43)
- [x] **PDF:** in EN, SV or DE, with the company logo, generated in under 3 seconds. (T44; measured again on Hostinger after the first deploy)
- [x] **Payment status:** open, then paid (with the payment date). An invoice is overdue when its due date passes unpaid, and Owners and Managers are told once. (T45)
- [x] **Locking:** issued invoices can't be edited. The Owner cancels one by creating a cancellation invoice (kreditfaktura / Stornorechnung) with its own number, which references the original. It needs a fresh 2FA code. If the invoice was already paid, it shows "To repay" until the money is returned. (T43, T45)
- [x] **Kept as long as the law says:** invoices for 8 years after the year of issue, and accepted quotes for 8 (SE) or 6 (DE), even when the customer is deleted. Quotes that came to nothing go 2 years after their valid-until date. (T43)

### calendar
- [x] Appointments have a title, start and end time, one or more staff, an optional customer, location and notes.
- [x] Day, week and staff views, built without paid calendar libraries. The staff view shows one column per employee.
- [x] The app warns when a staff member is double-booked or on approved leave.
- [x] Times are correct across daylight-saving changes (stored in UTC, shown in the company's time zone).
- [x] An Employee changes only appointments where they're the only person. Owners and Managers change all of them.
- [x] People are told when they're put on an appointment, when its time or place changes, and when it's gone.
- [x] Every view marks double-bookings and absences. Colleagues see absences from the current week on.
- [x] Appointments are deleted two years after they end, and with their customer.

### finance
- [x] An expense records date, supplier, gross amount, VAT rate, description and who paid, with a receipt photo or PDF upload (INP-5).
- [x] An Employee's expense counts once an Owner or Manager approves it. An approved expense can't be changed, only cancelled with a reason.
- [x] What a person paid shows "To pay back" until the day it was paid back is entered.
- [x] Approvers are told when an expense is sent, and the sender when it's rejected.
- [x] Approved and cancelled expenses are kept to the end of the 8th year after the expense, with the receipt, even when the person is deleted.
- [x] Income comes from paid invoices, by payment date.
- [x] A monthly overview shows income, expenses and profit for the current year, as a chart and a table, in the company's currency and without VAT.

### insights
- [ ] **Dashboard:**
  - my tasks due today or overdue
  - today's appointments
  - open invoices (count and amount)
  - income this month so far
  - what's waiting: overdue invoices, and leave and expenses this person can approve
- [ ] The dashboard follows roles: Employees see only their own tasks and appointments. The figures and what's waiting are for Owner and Manager.
- [ ] **Reports:**
  - income per month over the last 12 months
  - top 10 customers by income this year, without naming deleted customers
  - open invoices by age, counted from the due date: not due yet, 1–30, 31–60 and more than 60 days late
- [ ] Income is what the monthly overview counts: paid invoices, by payment date, without VAT. The figures agree with the overview and the invoice list.
- [ ] **Customer history tab:** one timeline of the customer's quotes, invoices, appointments and notes, one line each with where it stands now. Employees see the appointments and notes.

---

## 6. Tech stack (approved, free only)

All of these are free and open source, with no paid tier needed. Each new dependency's licence is checked when it's added (DEP-3).

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) | One language for browser and server, with types catching mistakes early |
| Runtime | Node.js 24 LTS | Hostinger runs 18/20/22/24. Your PC has Node 26, so install 24 for development to match. |
| Server | Fastify 5 | Mature security plugins (helmet, rate limit, CSRF, cookies, upload limits). Hostinger supports the Fastify app type. |
| Auth | Better Auth, hashing with Argon2id via `@node-rs/argon2` | Email and password, TOTP 2FA, backup codes, sessions stored in the database, rate limits stored in the database. Its settings are checked against AUTH and SES rules in `spec/SPEC-identity.md`. |
| Database | MariaDB (local) / MySQL-MariaDB (Hostinger), with Drizzle ORM | Queries are parameterized by default (INP-3), typed, with migration files |
| Validation | Zod, shared by browser and server | One schema per form, enforced on the server (INP-1) |
| Frontend | React 19 + Vite, React Router, TanStack Query | Single-page app behind a login |
| UI | Tailwind CSS 4 + shadcn/ui (Radix), Sonner | Accessible building blocks, designed with Impeccable and Emil Kowalski's skills |
| i18n | i18next | EN/SV/DE/AR, with RTL handled by `dir` and logical CSS properties |
| Charts / kanban | Our own SVG chart (`spec/SPEC-finance.md` §8) / dnd-kit (`@dnd-kit/core`) | Free and accessible. Recharts was planned. It's free too, but brings ten packages for one small chart |
| Calendar | Own day, week and staff views (`spec/SPEC-calendar.md` §7) | FullCalendar's staff view is paid. The free libraries bring many packages or a second framework |
| PDF | PDFKit (chosen in `spec/SPEC-sales.md` §9) | Pure JavaScript, because shared hosting can't run a headless browser. It makes PDF/A-3, which German e-invoices need later (checked with veraPDF in T44). |
| Email | Nodemailer over SMTP with a Hostinger mailbox | Included in the existing plan |
| Background jobs | Hostinger cron running job scripts | Respects the 120 s request limit |
| Tests | Vitest, Fastify `inject`, Playwright | Unit, API and browser tests |
| Security scans | OWASP ZAP (baseline scan), gitleaks, `pnpm audit` | Free tools for the full security test passes |
| Package manager | pnpm 12 | Blocks dependency install scripts by default (DEP-3). Whether Hostinger's build supports it is checked in T05. |
| Quality | ESLint (typescript-eslint) + Prettier, knip | Linting, unused packages (DEP-2) |
| CI and deploy | GitHub Actions, then Hostinger deploy from GitHub | Free on public repos (unlimited minutes) and private repos (2,000 minutes/month) |

**Why not Next.js:** a single-page app plus a separate API keeps a clear line between browser and server. It also makes the strict CSP in HDR-2 simple (no inline scripts and no nonces), and it's lighter on shared hosting.

---

## 7. Commands

```
pnpm install --frozen-lockfile   # install exactly what the lockfile says
pnpm dev                          # browser app + server with live reload
pnpm build                        # client → dist/client, server → dist/server
pnpm start                        # node dist/server/index.js (what Hostinger runs)
pnpm typecheck                    # tsc --noEmit
pnpm lint                         # eslint .
pnpm test                         # vitest run (unit + API tests)
pnpm test:e2e                     # playwright test
pnpm setup:local                     # local only: create the databases and users, fill in .env
pnpm db:generate                  # create a migration from schema changes
pnpm db:migrate                   # apply migrations
pnpm db:seed                      # fictional demo companies (SE and DE)
pnpm audit --prod                 # DEP-1
pnpm knip                         # DEP-2
gitleaks git                      # GIT-1, scans full history
```

---

## 8. Project structure

```
Business/
├── CLAUDE.md              how every session works here
├── app.md                 this spec
├── chat.md                decision log
├── security_Rules.md      binding security rules
├── COMPLIANCE.md          data classification and controls (created with the first schema)
├── spec/                  SPEC-<module-id>.md, one per module
├── tasks/                 plan.md and todo.md
├── src/
│   ├── client/
│   │   ├── modules/<module-id>/   pages and components for that module
│   │   ├── components/            shared UI
│   │   └── i18n/                  en.json, sv.json, de.json, ar.json
│   ├── server/
│   │   ├── modules/<module-id>/   routes.ts, service.ts, db.ts, *.test.ts
│   │   ├── security/              headers, CSRF, rate limits, env check
│   │   └── jobs/                  the daily job that cron calls (backup, retention, later overdue)
│   └── shared/
│       ├── jurisdiction/          se.ts, de.ts, index.ts (+ tests)
│       └── …                      Zod schemas, types, money helpers
├── migrations/            Drizzle migrations (never edited once applied)
├── tests/                 repo-level checks (e.g. secrets and supply-chain settings)
├── e2e/                   Playwright tests
├── .githooks/             pre-commit hook (gitleaks)
└── .env.example           placeholder values only (SEC-1)
```

---

## 9. Code style

```ts
// src/server/modules/customers/routes.ts
export const customerRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/api/customers/:id',
    {
      preHandler: [requireAuth, requirePermission('customers:read')],
      schema: { params: CustomerIdParams }, // Zod: validated before the handler runs
    },
    async (req) => {
      // always scoped to the user's company (ADM-1)
      const customer = await customers.findById(req.user.companyId, req.params.id);
      if (!customer) throw app.httpErrors.notFound();
      return toCustomerDto(customer); // explicit list of fields returned, nothing extra
    },
  );
};
```

Conventions:
- **Naming:** files are kebab-case, variables camelCase, types and components PascalCase.
- **Money:** always integer minor units, named `…Minor` (`totalMinor`), stored with the currency code. Never use floats for money.
- **Dates:** UTC ISO strings in the API, shown in the company's time zone.
- **Access:** every query takes `companyId`. Every route declares `requireAuth` and a permission.
- **Country rules:** all country-specific logic lives in `jurisdiction`. No `if (country === 'SE')` anywhere else.
- **Text:** no text written directly in components. All strings go through i18n keys.
- **Exports:** named exports only. One module never imports another module's `db.ts`; it calls that module's `service.ts`.

---

## 10. Testing strategy

**Tests are written alongside every feature** (owner's decision, 2026-11-28). Each slice ships with its tests, following test-driven-development and REV-2.

| Level | Tool | What it covers |
|---|---|---|
| Unit | Vitest | `jurisdiction` (100% branch coverage), money and VAT math, invoice numbering, leave balance, permission checks |
| API | Vitest + Fastify `inject` with a real test MariaDB | Every route: success, 422 on bad input, 401 logged out, 403 wrong role, and 403/404 for other users' or companies' records (ADM-1) |
| Browser | Playwright | One main journey per module, in EN and AR (RTL), at 1440 px and 375 px, for an SE and a DE company where it matters |
| Security | Vitest + a post-deploy script + OWASP ZAP | Every Done when line in security_Rules.md |

Coverage target: 80% of lines on the server overall.

**Full security test passes** (the owner left the timing to Claude). Each pass runs every applicable rule in security_Rules.md and updates its Report:

| # | When | Why then |
|---|---|---|
| 1 | After `identity` | Login, sessions, 2FA, CSRF and rate limits are the highest-risk code |
| 2 | Before the first deploy of real features (the hosting spike, task T05, only deploys a hello-world page) | HTTPS, headers, exposed files and debug mode can only be checked live |
| 3 | After `sales` and `finance` | Money, PDFs and file uploads |
| 4 | Before V1 is called done | Full review (REV-1), OWASP ZAP baseline scan, dependency and Git history scans |

---

## 11. Boundaries

- **Always:**
  - read [CLAUDE.md](CLAUDE.md), this file, [security_Rules.md](security_Rules.md) and the latest [chat.md](chat.md) entries before every step
  - write the module spec before building the module
  - build in small slices, each with its tests, and leave the app working after each one
  - scope every query to the company
  - calculate money on the server
  - log owner decisions in chat.md, and update this file when scope changes
- **Ask first:**
  - adding a dependency (it must be free and open source)
  - schema changes once deployed data exists
  - anything on the GEN-2 list
  - moving features between phases
  - every Hostinger deploy
  - claiming a domain
- **Never:**
  - add anything paid
  - edit an applied migration
  - edit an issued invoice
  - deploy while a Critical security rule fails
  - use real personal data
  - build a feature that isn't in an approved spec

---

## 12. Success criteria for V1

1. Every acceptance criterion in §5 passes for each role it applies to.
2. Every screen works in EN, SV, DE and AR (mirrored RTL), in light and dark themes, at 360 px and 1440 px.
3. A sample invoice for each country, with and without the small-business exemption, contains every legally required field. The check is against Skatteverket's rules for Sweden and § 14 UStG for Germany, with the sources linked in `spec/SPEC-sales.md`.
4. Every Critical and High rule in security_Rules.md passes, and all four security test passes are recorded in its Report.
5. **Performance:**
   - dashboard loads its main content in under 2.5 s on simulated 4G
   - API p95 under 300 ms with 10,000 customers and 10,000 invoices
   - invoice PDF in under 3 s
6. **Accessibility:** WCAG 2.2 AA on the main flows (keyboard use, contrast, screen-reader labels).
7. **Live:** running on the Hostinger target, deployed from Git, with demo data and one backup restore tested.

---

## 13. Out of scope for V1 (deferred)

From the original list unless noted. Each line gets its own delta spec when it's picked up. Anything that normally costs money is only built if a free option exists.

**Phase 2 (➕)**
- **Core:**
  - full audit log of field changes (the security log is in V1)
  - global search
- **Tasks:**
  - recurring tasks
  - file attachments
  - checklists
  - @mentions
- **Customers:**
  - leads pipeline
  - CSV import/export
- **Sales:**
  - automatic payment reminders (betalningspåminnelse / Mahnung)
  - Stripe payment links (Stripe test mode is free)
  - **e-invoicing:** ZUGFeRD (DE) as the first extension after V1 (SPEC-sales §10), then XRechnung (DE) and Peppol BIS (SE)
  - OCR payment references (SE)
- **Finance:**
  - expense categories
  - VAT return summary (momsdeklaration / Umsatzsteuervoranmeldung)
  - accounting export: SIE (SE), DATEV (DE)
- **Calendar:**
  - public booking page
  - email reminders (SMS only if a free option exists)
  - Google Calendar sync
- **Staff:**
  - time tracking
  - shift planning
- **Products:**
  - catalog with prices
  - stock levels and low-stock alerts
- **Communication:**
  - email notifications
  - announcements board
- **Documents:**
  - file storage per customer or project
  - document templates
- **Reports:**
  - employee hours
  - task completion rate
- **Added by this spec:**
  - Arabic invoice PDFs
  - ~~a public demo login with data that resets on a schedule (useful for the CV)~~ **Moved into V1 on 2026-12-14** as the demo company (SPEC-website §9, T24d).
  - refusing a TOTP code that was already used within its 90 seconds (found while designing T20; Better Auth doesn't remember used codes)
- **Added by the T25 specs (2026-12-20):**
  - business-letter details for German legal forms beyond a GmbH or UG, such as an AG or a GmbH & Co. KG
  - more than one number series per kind of document
  - showing the company logo in the app's header
  - exports built in the background, for companies too big for one request
  - restoring one company from a backup
  - off-site backups (a third-party service, GEN-2)
  - an Impressum per company, once companies have public pages
  - Owners editing their staff privacy notice
  - people exporting or deleting their own data without their Owner
- **Added by the T31 specs (2026-12-22):**
  - several contact people or addresses per customer
  - spotting and merging duplicate customers
  - renaming a tag everywhere at once
  - checking VAT IDs against the EU's VIES service (a third-party service, GEN-2)
  - a reminder to delete customers archived for a long time
  - leave entered by a manager on someone's behalf
  - counting only the weekdays a part-timer works, and weekend shifts
  - a leave year that differs from the country's
  - carrying leave days over automatically
  - employees without an account, end dates of employment, and more than one manager
- **Added by the T37 specs (2026-12-23):**
  - an order of one's own within a column of the board, and columns of one's own
  - several assignees on one task, and tasks that depend on each other
  - notifications for a changed due date or status
  - a task's due date in the calendar
  - sending quotes and invoices by email from the app
  - reverse charge, sales within the EU, exports, margin schemes and self-billing
  - invoices before delivery, part payments, deposits and final invoices
  - ROT and RUT deductions (SE), Skonto (DE), and rounding to whole kronor
  - late fees, payment QR codes and other currencies
  - tagged PDFs for screen readers
- **Added by the T46 specs (2026-12-25):**
  - repeating appointments, and appointments for a whole day without times
  - dragging an appointment to another time or person
  - private appointments
  - working hours per person, and suggesting a free time
  - a month view, printing the calendar, and searching appointments
  - booking rooms, vehicles and other things
  - telling an approver which appointments are in the way of a leave request
  - several VAT rates or receipts on one expense, and money back from a supplier
  - reading the amount from a photo of the receipt
  - receipts as XML e-invoices, such as XRechnung
  - mileage, daily allowances, budgets and limits per person
  - expenses that repeat, and billing an expense on to a customer or project
  - a list of suppliers
  - income that isn't an invoice in the app, and financial years that differ from the calendar year
- **Added by the T52 spec (2026-12-26):**
  - choosing a period or a year in the reports, and comparing with the year before
  - printing the reports or sending them by email
  - moving, hiding or adding parts of the dashboard
  - goals to measure the figures against
  - a checklist for new companies
  - filtering or searching a customer's history, and tasks and expenses in it
- **Added by SPEC-website (2026-12-14):**
  - a switch on the website for its calm version (the system's reduced-motion setting decides in V1)
  - prerendering the website's facts and screens for visitors without JavaScript
  - stock photos on the website
  - a public page for each company

**Advanced (🚀)**
- **Core:** multiple locations
- **Tasks:**
  - Gantt view
  - task templates
- **Customers:**
  - email campaigns
  - loyalty points
- **Sales:**
  - recurring invoices and subscriptions
  - credit notes beyond cancellation invoices
- **Finance:**
  - bank sync (only with a free provider)
  - cash-flow forecast
- **Calendar:**
  - deposits on booking
  - waitlist
- **Staff:**
  - payroll export
  - document storage (sick notes are health data, so they need their own review)
- **Products:**
  - purchase orders
  - barcode scanning
- **Communication:**
  - team chat
  - WhatsApp Business (its API is paid, so likely dropped)
- **Documents:** e-signature
- **Reports:** custom reports and Excel/PDF export
- **Integrations:**
  - Stripe
  - Google
  - accounting software
  - public API and webhooks

---

## 14. Risks

| Risk | Mitigation |
|---|---|
| Uploaded files (receipts, logos) might be wiped when Hostinger redeploys the app folder | **Resolved in T05:** the deploy folder is replaced each time, but `$HOME/erp-storage` (the domain folder) survived 4 deploys, so `STORAGE_DIR` points there. |
| A Git deploy puts source files on the server, which may make them reachable from the web | **Checked in T05:** the source is on the server but not served, because every request goes through the app. `scripts/probe-live.sh` checks this after every deploy. |
| Logs reset on every Hostinger deploy (found in T05) | Logs that must be kept (LOG-4) are written to `STORAGE_DIR` or the database, not only to stdout |
| Hostinger gives each database only one user with full rights, so DB-1's read/write-only app user isn't possible there (found in T07) | Decide with the owner when the production database is created: a recorded exception with mitigations, plus how migrations run in production. The security log's lock no longer depends on it: database triggers refuse edits whoever asks (owner's decision, 2026-12-11, T24). Check then that Hostinger allows creating triggers. |
| Shared hosting limits: processes, memory, 120 s requests | Keep requests short, run exports and backups as cron jobs, measure PDF time |
| Better Auth may not match every rule exactly (Argon2id, `__Host-` cookies, 2FA for all) | Checked against its official docs in `spec/SPEC-identity.md`. Any gap is fixed or recorded as an exception. |
| Two countries' tax rules double the legal detail | All of it lives in `jurisdiction`, with every value linked to an official source and covered by tests |
| A public repo exposes any leaked secret instantly | gitleaks pre-commit hook and CI from the first commit, plus GitHub push protection (GIT-1) |
| Local tools differ from Hostinger: MariaDB 11.8 locally, and Hostinger's MariaDB and pnpm versions aren't known yet | T05 and T07 check Hostinger's versions. Use only SQL that runs on both. |

---

## 15. Setup needed before building

| Step | Who |
|---|---|
| Install Node 24 LTS, pnpm, MariaDB and gitleaks on this PC | Claude, with the owner's OK |
| Create a GitHub repo (public suits a CV, and it gets free secret scanning), and connect GitHub in hPanel for deploys | Owner |
| Create a Hostinger mailbox for app emails (e.g. `noreply@…`) and put its password in hPanel's environment variables | Owner |
| Pick the domain: claim the free one or use another | Owner (Claude can claim it once the owner approves) |
| Accept Hostinger's DPA and turn on 2FA for the Hostinger account | Owner |

---

## 16. Decisions (answered 2026-11-28)

| Question | Answer |
|---|---|
| Single business or SaaS? | ~~One company per installation~~ **Changed 2026-11-29:** a multi-company service, still a portfolio project for the CV. It has a public website, company sign-up, and workspace sign-in. After V1, paid plans (Stripe test mode) and a subdomain per company (plan.md Phase 10). |
| App name | **ERP System** |
| Lock issued invoices and add cancellation invoices in V1? | Yes |
| Tech stack | Yes, with **everything free and open source**, no paid tools |
| Testing | Write tests alongside every feature. Full security test passes run when Claude judges it's time (schedule in §10). Follow the security rules throughout. |
| Process | Read the project `.md` files before every step |
| Permission matrix | Yes, as written |
| Country | **Sweden and Germany, switchable per company.** The owner is in Helsingborg, Sweden. |
| Languages | **English, Swedish, Arabic, German** |

**Open since 2026-11-29:** the sign-in flow, workspace addresses, payments, a domain for subdomains, and the website's languages. Each has a recommendation in `tasks/plan.md` (Open questions 3–7) and is settled by the task that needs it. *The website's languages were settled on 2026-12-14: all four, with Arabic mirrored (SPEC-website).*

---

## 17. Next steps

1. **planning-and-task-breakdown:** turn the build order into `tasks/plan.md` and `tasks/todo.md`. The owner approves the plan.
2. **Module specs:** write `spec/SPEC-platform.md` and get it approved, then repeat for each module in build order.
3. **incremental-implementation and test-driven-development:** build slice by slice, each with its tests, checked against its spec and the security rules.
4. **code-review-and-quality and security-and-hardening:** review each module, and run the security test passes on the schedule in §10.
5. **shipping-and-launch:** pre-launch checklist, deploy to Hostinger (after the owner's OK), monitoring and a rollback plan.
