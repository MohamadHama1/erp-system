# Spec: privacy — V1

- **Module:** `privacy` (app.md §4). Tasks T28 (export and deletion), T29 (legal pages) and T30 (backups and retention) in `tasks/todo.md`.
- **Status:** approved by the owner on 2026-12-20 ("Approve them"), with the recommendations for Open questions 1–3. This is the GEN-2 approval for §15's items, and the approval of its exception, now in security_Rules.md's Exceptions table.
- **The owner's decisions on 2026-12-20,** asked before writing:
  - **Legal pages:** "Service pages + staff notice (Recommended)". ERP System's own privacy notice, imprint and terms, plus a privacy notice each company shows its staff. No Impressum per company.
  - **Contact details:** "Name and a site mailbox (Recommended)". Your name and a mailbox on the site's domain. No postal address.
  - **Deleting a company:** "Yes, export first (Recommended)". Owners can delete their company in V1, after the export step.
- **Builds on:** SPEC-identity (accounts, memberships, re-authentication, the security log), SPEC-company, SPEC-notifications and SPEC-jurisdiction (retention periods, legal page list).

## 1. Objective

Make the app keep its promises about personal data:
- An Owner can hand anyone a copy of their data, or the whole company's.
- An Owner can delete a person, or the whole company, without breaking the records the law requires.
- Visitors and staff can read what happens to their data.
- Nothing is lost when something goes wrong, and nothing is kept longer than it should be.

**What success looks like:** an Owner asked "what do you hold about me?" downloads the answer in a minute. A person who leaves is gone from every table, except where the law says a record stays, and the Owner was told which before confirming. Every night's backup exists, can be restored, and is gone after 30 days.

**User stories:**
- **An Owner:** "I export one employee's data, a customer's, or everything the company has, as files I can open."
- **An Owner:** "I delete someone who's left. I see beforehand what's erased, what's kept because the law requires it, and until when."
- **An Owner:** "I can close my company: I download its data first, then it's gone."
- **A member of staff:** "I can read what the company's app stores about me, and why."
- **A visitor:** "I can read who runs ERP System, what it does with my data, and its terms."

## 2. Decisions this spec builds on

- **app.md §5, privacy:** legal pages per country; exports of one customer, one employee or the whole company as a ZIP of JSON and CSV (GDPR Art. 15 and 20); deletion after re-authentication, with records that must be kept anonymised and kept for the retention period (DB-5); nightly backups kept 30 days, with a tested restore (DB-4); a daily job that deletes data past its retention (LOG-4).
- **app.md §3:** deleting a person erases their personal data everywhere else and anonymises them in records that must be kept (GDPR Art. 17(3)(b)).
- **The permission matrix:** the security log, data export and deletion are the Owner's alone (`privacy:export`, `privacy:delete`).
- **ADM-2:** destructive admin actions need the password or a 2FA code again. Identity's re-authentication allows them for 5 minutes after a fresh code.
- **COMPLIANCE.md:** credentials (password hashes, TOTP keys, backup codes, token hashes, session tokens) are never exported.
- **T05:** files persist under `STORAGE_DIR`, outside each deploy's folder. Hostinger allows no long-running worker, and each request has 120 seconds (app.md §2).
- **app.md §6:** background jobs run from Hostinger's cron.

## 3. Who is responsible for what

This decides what the legal pages say and what the tools must do.

- **ERP System's operator (you)** is the **controller** for the service itself: the website, sign-up, accounts, sign-in, and the security log that protects them.
- **Each company** is the **controller** for its business data: its staff, customers, invoices and the rest. ERP System **processes** that data for the company (GDPR Art. 28). The terms (§8.1) hold the processing terms.
- **Hostinger** hosts the app, its database and its email, as ERP System's sub-processor, under the DPA you accept in hPanel (app.md §15).
- **So the tools are the company's:** the Owner answers their staff's and customers' requests with export and deletion. ERP System answers requests about accounts through its own mailbox.

## 4. The framework: each module declares its personal data

Every module that stores personal data registers one handler with `privacy`:

```ts
registry.register({
  module: 'identity',
  tables: [users, accounts, memberships, /* … */],         // every table it owns
  exportCompany(ctx, out),                                  // writes its files for the whole company
  exportPerson(ctx, subject, out),                          // writes its files for one person
  describeErasure(ctx, subject) → Outcome[],                // what will happen, before confirming
  erasePerson(ctx, subject) → Outcome[],                    // inside the shared transaction
  eraseCompany(ctx),                                        // inside the company's deletion
  noticeSections: ['identity.account', 'identity.security'], // its parts of the staff notice (§8.2), from T29
});

type Subject = { kind: 'member'; userId: string } | { kind: 'customer'; customerId: string };
type Outcome =                                              // rows: how many of the table's rows are theirs
  | { table: string; action: 'deleted'; rows: number }
  | { table: string; action: 'anonymised'; rows: number }  // links to the person become "A former member"
  | { table: string; action: 'kept'; rows: number; until: IsoDate; why: LegalReason }; // a record the law requires, unchanged
```

- **As built in T29 (2026-12-21):** `noticeSections` names sections from one list in `src/shared/privacy/notice.ts`, in the notice's order. The registry refuses a section two handlers claim, and a test checks the registered handlers name every one.
- **As built in T28 (2026-12-21):** a handler gets a context rather than the transaction. `ctx.scope` is the transaction's company scope (TEN-1), and `ctx.afterCommit(task)` deletes files once the transaction has committed. `identity`'s handler lives in `src/server/modules/identity/personal-data.ts`, since only `identity` may reach the tables without `company_id`. It runs first in an export and last in a deletion, after every table that points at its users. A table with none of the person's rows isn't listed.

- **Nothing can be forgotten.** A test checks that every table in the schema belongs to exactly one handler, or to a short list of tables that hold nothing tied to a person: the migration history, `rate_limit_counters` (keyed hashes that can't be traced back), `job_runs` and `retired_workspaces`. A new module's table fails the build until it's declared. Another test checks every column appears in COMPLIANCE.md (DB-6).
- **One transaction.** A deletion runs every handler's `erasePerson` in one database transaction: it all happens or none of it does. Files are deleted after the commit; a file left behind by a crash is removed by the daily orphan sweep (§10).
- **Kept means unchanged.** Where the law requires the exact record, such as an issued invoice's buyer, the record stays as it is until its retention ends (`jurisdiction.retention`), then the daily job deletes it. Where it only needs the record, not the person, the link to the person is anonymised. Each module's spec says which applies to each of its tables.
- **T28 registers the handlers that exist:** `identity`, `company` and `notifications`. Every later module brings its own. `customers` did in T32, the first with someone to delete who isn't a member: the other handlers have nothing about a customer. `staff` did in T34, and `tasks` in T38 for projects and in T39 for tasks.

## 5. Export (T28)

### 5.1 What and who

- **Three scopes:** one member (any role, the Owner included), one customer (T32), or the whole company.
- **Who:** Owners only (`privacy:export`), with a fresh 2FA code: an export holds everything. A person who wants their own data asks their Owner; ERP System's privacy notice says so.
- **Where:** a member's page (**Export their data**), a customer's page (T32), and the company settings (**Export all company data**).

### 5.2 The file

A ZIP named `erp-system-<workspace>-<scope>-<date>.zip`:

```
README.txt          what each file holds, in the Owner's language and English
manifest.json       scope, time, app version, and every file with its SHA-256
identity/members.json
identity/members.csv
identity/sessions.csv
identity/security-log.csv
company/profile.json
notifications/notifications.csv
files/company/logo.png
files/sales/invoices/Faktura-F-2026-0001.pdf
…                   one folder per module, as each registers
```

- **JSON** holds everything, nested as it belongs together. **CSV** gives each table-shaped part as rows a spreadsheet opens: UTF-8 with a byte-order mark (so Excel reads å, ä, ö and Arabic), commas, quoted as RFC 4180 says.
- **Spreadsheet formulas are defused.** A cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'`, so a customer named `=HYPERLINK(…)` can't run when the Owner opens the file (CSV injection).
- **Never in an export:** credentials (§2) and other companies' data.
- **In it:** for a member, their account, memberships, sessions (devices, IPs, times), sign-in places, invitations to their email, the security log entries about them (the last 90 days), and the notifications they received; for the company, all of that for everyone, plus the profile with its ID numbers and bank details decrypted, the logo, and every later module's data and files.
- **File names inside the ZIP are ours.** Uploaded files keep their random stored names. PDFs of quotes and invoices are named after their number, with every character but letters, digits, dots and hyphens replaced (T44). Nothing else a person typed becomes a path, so the ZIP can't point outside its folder when unpacked.

### 5.3 How it's made

- **Built while it downloads, nothing stored.** The server writes the ZIP straight into the response, so no copy sits on the server afterwards.
- **No new dependency.** Node's own `zlib` deflates and computes the CRC-32 (`zlib.crc32`, Node 22.2 and later); `privacy` writes the ZIP's headers itself, which is about 150 lines with tests.
- **Within Hostinger's 120 seconds.** A demo company's full export must finish in under 5 seconds; a test measures it. A company too big for one request is a known V1 limit (§19).
- **Logged:** `privacy.exported`, with the scope and the subject's ID. A whole-company export also **emails every Owner**, naming who exported it and when.

## 6. Deleting a person (T28)

- **Who can be deleted:** any member except yourself, by an Owner (`privacy:delete`). Customers too (T32, SPEC-customers §7). An Owner leaves by deleting the company (§7), or by being deleted by another Owner.
- **The flow:**
  1. **Delete permanently** on the person's page.
  2. A page lists, from every handler's `describeErasure`, what will be **deleted**, what will be **anonymised**, and what will be **kept** unchanged, until when, and why.
  3. It offers **Export their data first**.
  4. The Owner types the person's email, or a customer's name, and enters a fresh 2FA code.
- **What happens today** (later modules add theirs):

  | Data | Outcome |
  |---|---|
  | Account, password, 2FA, backup codes, sessions (signed out everywhere), memberships, known devices, sign-in places, reset links, invitations to their email | Deleted |
  | Notifications they received | Deleted |
  | Notifications about something they did | Anonymised: "A former member" |
  | Security log entries about them | Kept until they're 90 days old (LOG-4), then deleted as usual: the exception in §15 |

- **It runs again after a clash (T32).** MariaDB 11.6 and later refuses a transaction that meets a row changed since it began (`ER_CHECKREAD`), and any sign-in can change one. Nothing has been deleted by then, so the whole transaction runs again, up to three times in all (`retryOnClash`). The company's deletion does the same.
- **Afterwards** their email is free to sign up again, and the Owner sees "Oskar Nyberg was deleted" once.
- **Logged:** `privacy.person_deleted`, naming the target's former ID. For a customer, `privacy.customer_deleted` (T32).

## 7. Deleting the company (T28, the owner's decision)

- **Where:** company settings, last, under **Delete this company**. Owners only.
- **The flow:**
  1. **Download your company's data**: the whole-company export (§5).
  2. Tick **"I've downloaded the export, or I don't need it."** The page says plainly that records the company must keep by law (invoices for 7 or 8 years, ledgers for up to 10) are its own to keep, and will be gone from ERP System.
  3. Type the workspace address and enter a fresh 2FA code.
- **What happens:**
  - Every member is **emailed** that the company and their account were deleted, before anything is removed.
  - Every handler's `eraseCompany` runs in one transaction: every company row, every member's account (each account belongs to one company, T23a), every session.
  - The company's folder under `STORAGE_DIR/uploads` is deleted.
  - The security log's entries for the company age out at 90 days (§15).
  - **The workspace address is reserved for 90 days,** so nobody can take it at once and receive the old company's bookmarks and links.
  - The Owner lands on the sign-in page, `/login`, with "Your company was deleted."
- **No undo.** The nightly backups (§9) and Hostinger's own still hold it until they age out, as DB-5 allows. Restoring a single company from a backup isn't built (§19).
- **The demo's clean-up uses it too (T24d):** the same deletion as a system job, without emails or a code. A demo company's address isn't reserved, and the event is `demo_deleted` (SPEC-website §9.6).
- **Logged:** `privacy.company_deleted`.

## 8. Legal pages (T29)

### 8.1 ERP System's own pages

The website's footer links to them: `/legal/privacy`, `/legal/imprint` and `/legal/terms`.

- **Built like the website:** plain pages in the same Vite build, without React, with the website's header, footer, styles and language menu, under the same CSP. In all four languages with Arabic mirrored; each says that the English version applies if they differ.
- **Who runs it:** your name and a mailbox on the site's domain, such as `privacy@…` (you create it in hPanel). No postal address. It's described as a non-commercial portfolio project.
- **The privacy notice** covers what ERP System controls (§3):
  - what it collects: account details, the password's hash, 2FA, sessions with IP and browser, the security log, rate-limit hashes, sign-in countries looked up locally in DB-IP's data, and the emails it sends
  - why, and the legal basis for each
  - how long, from COMPLIANCE.md
  - who else handles it: Hostinger, and nobody else; no analytics, no advertising, only the cookies the app needs
  - people's rights, and the complaint route to IMY, the Swedish authority, since you run it from Sweden
  - the credit "IP Geolocation by DB-IP", linked to db-ip.com (its CC BY 4.0 licence asks for it)
  - that companies' business data is the company's to answer for (§3)
- **The terms:**
  - a free portfolio project, provided as is, without promises of availability
  - please use made-up data, and never health or other special data
  - the processing terms for companies' data (Art. 28): only on the company's instructions, kept confidential, the security measures, Hostinger as sub-processor, help with people's requests through export and deletion, and deletion when the company is deleted
  - how to delete a company
- **Imprint:** your name, the mailbox, the non-commercial purpose, and the source code's address.
- **They go live with the website** (SPEC-website §13). Each shows the date it last changed.
- **As built in T29 (2026-12-21):**
  - **The mailbox is a setting, `CONTACT_EMAIL`**, required in production like `OPS_ALERT_EMAIL`: one address, with no name. Each built page holds a placeholder; at startup the server fills it in (escaped, and percent-encoded in the `mailto:` link) and keeps the page in memory with its br and gzip copies. A page without the placeholder stops the start. The built files under `/legal/` are never served as they are (404, however the path is spelled), and the pages count toward the general rate limit.
  - The pages share the website's base styles (`website/base.css`), fonts and early language script, and use the same language menu. A language picked there is remembered; one from `?lang=` in the address isn't.
  - German titles carry soft hyphens (`Datenschutz&shy;erklärung`, `Nutzungs&shy;bedingungen`), since a browser without a German hyphenation dictionary would otherwise break them anywhere on a narrow phone. The staff notice's Swedish title has one too (`Integritets&shy;meddelande`).
  - The data centre is in the EU, as the privacy page says (the owner's answer, 2026-12-21).

### 8.2 The staff privacy notice (each company's)

- **Where:** `/c/<ws>/privacy`, for every member, linked from the account menu. The invitation page links to it too, readable with the invitation's link, so people can read it before they join (Art. 13).
- **Languages:** the company's country's language and English (SV and EN, or DE and EN), with a switch. Arabic speakers see English first.
- **Filled from the company's profile:** its name, address and privacy contact (SPEC-company §3.1). No ID numbers: a sole trader's org. number is their personnummer.
- **Built from parts:** each handler names its sections (§4). Each says what the app stores about staff, why, on what legal basis (the employment contract, a legal duty, or the company's legitimate interest) and for how long. The notice grows as modules arrive, and a test checks that every handler's sections exist in both languages.
- **Who to complain to:** in Sweden, IMY. In Germany, the data protection authority of the company's federal state: `jurisdiction` gains the 16 authorities, with their addresses and sources.
- **The company answers for it.** Owners see a note above it: "ERP System wrote this from your company's details. Check it fits how your company works." It isn't legal advice, and in V1 it can't be edited (§19).
- **As built in T29 (2026-12-21):**
  - **The page** sits in the frame of the sign-in pages, like "Two-step sign-in" beside it in the account menu: it's the account's own page, not one of the sidebar's modules. The Owner's note also lists what the company details don't give the notice yet (the address, the privacy contact, the federal state), with a link to them.
  - **The server sends facts, the browser has the words.** `GET /api/c/:ws/privacy/notice` (any member) and `POST /api/invitations/notice` (a working invitation token) both answer the company's name, address and privacy contact, the authority, the official list of authorities, and the sections. Only those columns are read, and nothing encrypted. The words are typed modules per language (`src/client/modules/privacy/notice-text/`), loaded with the notice only.
  - **No privacy contact:** the notice says to ask one of the company's Owners. **A German company without its federal state:** the notice links the Datenschutzkonferenz's list of the authorities instead.
  - **The invitation link's notice** shares the lookup's counter: both routes count in the same bucket, so 10 per 15 minutes covers the two together. A link that doesn't work answers 410, as the lookup does, and is logged without the token. The notice opens in place of the invitation's card and going back keeps what was typed; its links open in a new tab, since the invitation's link has already left the address bar.
  - **"The company's details" differs by country:** only a German GmbH or UG names managing directors and a supervisory board chair (§ 35a GmbHG), so the English words for a Swedish company mention the privacy contact only.
  - **The authorities** (`src/shared/jurisdiction/authorities.ts`): IMY and the 16 German states', each with its postal address and website, and a source checked on 2026-12-21: IMY's contact page, BfDI's page for each state, and the BayLDA's, Bremen's and NRW's own imprints where they differ. The freshness test covers them like every other source.

## 9. Backups (T30, DB-4)

- **Nightly,** by the daily job (§11):
  - **The database:** a dump written by the app itself, table by table, inside one consistent snapshot (a single read transaction). It's compressed with `zlib`, then encrypted with AES-256-GCM and a key of its own, `BACKUP_KEY`. It's stored as `STORAGE_DIR/backups/db/<date>.jsonl.gz.enc`.
  - **The uploads:** a snapshot of `STORAGE_DIR/uploads` in `STORAGE_DIR/backups/files/<date>/`, made of hard links. Uploaded files are never changed in place, only added and deleted, so a night's snapshot costs almost no space, and a deleted file stays only as long as the snapshots that hold it.
- **Kept 30 days,** then deleted by the same job. **Hostinger's own backups** are the second copy, on Hostinger's side.
- **Why the app writes the dump** rather than `mysqldump`: it works the same on this PC and on Hostinger without needing a database tool there, and the restore uses the app's own migrations.
- **`BACKUP_KEY` must also live off the server,** in your password manager: without it, no backup can be read.
- **Restoring:** `pnpm db:restore <file>` decrypts it, checks it was made by the same schema version, and loads it into an empty database. A test makes a backup of the seeded test database, restores it into a new one, and compares every table's rows.
- **The restore test (DB-4):** T30 restores one real nightly backup from Hostinger into a local database, and records the date and result in security_Rules.md's Report. After that, every quarter: todo.md gets a dated reminder each time.
- **Failures** email `OPS_ALERT_EMAIL`. A run that finds the last good one more than 26 hours old also says a night was missed.
- **As built in T30 (2026-12-21):**
  - **JSON lines, not SQL.** The restore inserts the values as parameters, so it never runs SQL out of a file (INP-3). The first line names the format and the schema version (the last migration), and the last one counts every table's rows.
  - **Left out:** sessions, sign-ins and sign-ups in progress, reset links, failed sign-in counters and rate-limit counters. They're short-lived, and some are credentials. After a restore everyone signs in again.
  - **Demo companies are left out too (T24d),** rows and files, so that a demo really is gone after its two hours. Their security events stay in.
  - **The file** starts with `ERPB`, a format byte and the nonce, all covered by GCM's tag. It's written under another name and renamed when it's whole, so a half-written file is never taken for a backup.
  - **The restore refuses,** before it changes anything: a changed or cut-off file or the wrong key (the whole file is checked before it connects), another schema version, and a database that holds any row. It loads in one transaction, so a file that turns out wrong halfway leaves nothing behind.
  - **How to restore:** set `BACKUP_KEY` in `.env` to the key the backup was made with, point the database settings at an empty database, and run `pnpm db:restore <file>` (`--test` loads the test database instead). The uploads are plain copies: put `backups/files/<date>/` back as `uploads/`.
  - **After restoring an older backup, repeat every deletion made since:** it brings back the people and companies deleted after that night (DB-5). The replaced database's security log says which (`privacy_person_deleted`, `privacy_company_deleted`), and so does the app's log.

## 10. Retention (T30, DB-5, LOG-4)

One daily job, after the backup. Each step deletes in batches, logs how many rows it removed, and goes on to the next step if one fails. One step deletes nothing: since T45, it tells Owners and Managers about overdue invoices (SPEC-sales §6).

| What | When it's deleted |
|---|---|
| Security log entries | 90 days old (LOG-4). Moved here from the app's in-process timer |
| Expired sessions, sign-up requests, reset links, used or expired invitations, throttles | As SPEC-identity says. Moved here from the in-process timer |
| Notifications | 90 days after their last update (SPEC-notifications §5) |
| Leave, of every type | Two years after the end of the leave year it ended in (SPEC-staff §10, T35) |
| Appointments | Two years after they end (SPEC-calendar §9, from T47) |
| Approved and cancelled expenses, with their receipts | At the end of the 8th year after the expense, from `jurisdiction` (SPEC-finance §10, from T50) |
| Rejected expenses, with their receipts | One year after the decision (SPEC-finance §10, from T50) |
| Reserved workspace addresses | 90 days after the company was deleted (§7) |
| Records kept for the law | When `jurisdiction`'s date has passed: invoices at the end of the 8th year after their year of issue, accepted quotes after 8 years (SE) or 6 (DE) (SPEC-sales §11, T43) |
| Quotes that came to nothing | Two years after their valid-until date (SPEC-sales §11, T43) |
| Uploaded files, PDFs of quotes and invoices, and receipts, that nothing points to | 24 hours after they were written (the orphan sweep) |
| Backups | 30 days old (§9) |
| Demo companies, with everything in them | 2 hours after they were started, by a job of their own every 10 minutes (§11, T24d). This job does it as well, in case that one has stopped |

**As built in T30 (2026-12-21):**
- The app's own timers are gone: only the daily job deletes old rows. The exception is the rate limiter, which still drops ended windows as it counts.
- An invitation goes 30 days after it was used, withdrawn or ran out. A failed sign-in counter goes 24 hours after the last failure, unless its wait is still running. An Owner's devices and countries go after 400 days unused.
- **It doesn't get in anyone's way.** A plain `DELETE … WHERE expires_at < now` also locks live rows, so it would wait for people using the app, or deadlock with them. Each batch reads the old rows' keys without locking, deletes exactly those, and runs again if the database reports a clash. A test holds a live row in every table while its step runs.
- Each module keeps its own deletions, and `src/server/jobs/retention.ts` lists them in order. The security log's cutoff uses the database's clock, as its triggers do.
- **Records kept for the law (T43):** the `quotes-and-invoices` step deletes each document once its `keep_until` has passed, with its lines. The date is worked out from `jurisdiction` when the document goes out. This spec planned an `expire` function in each handler, but the job already had a list of steps, one per module, so `sales` adds its own there.
- **PDFs of quotes and invoices (T44)** are in `STORAGE_DIR/uploads/sales/<company>/`, encrypted with `DATA_KEY`. Backups and the deletion of a company cover them like the logos. When a document's date has passed, its row goes first, and the orphan sweep takes the PDF later the same night. **Exports hold them decrypted,** as they were sent. One whose file was changed or lost is left out, and its `pdf` is empty in the data.
- **Receipts of expenses (T50)** are in `STORAGE_DIR/uploads/finance/<company>/`, encrypted in the same way, and backups, exports, deletions and the orphan sweep treat them the same. The `expenses` step deletes each expense once its `keep_until` has passed. A person's export has the receipts of the expenses they entered or paid.
- **An export can be at most 4 GB, with 65,535 files.** A bigger one is refused, not cut short. PDFs are about 20 KB each, so that's decades of a small business's documents.

## 11. Running jobs on Hostinger (T30)

Hostinger has no long-running worker, so the daily job needs a trigger. T30's first slice tests both ways on the real plan, and records which works in chat.md.

- **A, the recommendation:**
  - hPanel's cron calls the app once a night: `POST /api/jobs/daily`, with a token of at least 32 random bytes in the `Authorization` header, read by `curl` from a file only the hosting account can read.
  - The job runs inside the app, with the app's own configuration, and must finish within Hostinger's 120 seconds. If it grows, the backup and the retention become two calls.
  - The route is checked by the token in constant time, never by a cookie, so the CSRF check doesn't apply to it. Any other request gets 404. It's rate-limited, and every failed call is logged.
- **B:** hPanel's cron runs `node` on a job script directly. This needs a second copy of the database password and keys in a file for cron, since cron doesn't see hPanel's Node.js settings.
- **Every run is recorded** in `job_runs`: name, start, end, outcome and counts. There's no personal data in it.

**Tested on the real plan (2026-12-21): option A works.** A temporary cron job, removed afterwards with your approval, showed that Hostinger's cron can POST to the site over HTTPS with an `Authorization` header, that its curl (7.76.1) can read the header from a file, and that the server runs on UTC. Two limits to know: cron mangles `%`, and a command holds at most 255 characters.

**As built in T30:**
- **The route** has an access kind of its own, `job`: no session and no cookie, so the CSRF check skips it, and the token is checked before the body is read. A missing or wrong token gets the same 404 body as an unknown address, and `job_trigger_refused` in the security log. While `JOBS_TOKEN` isn't set, everyone gets 404.
- **One run at a time,** through a database lock. A second call gets 409. A run that never finished is marked failed by the next one.
- **A failed step** doesn't stop the others. The answer, the row and the email give step names, counts and error codes, never an error's message.

**Setting it up:**
1. Before the deploy that brings T30, make the two secrets on your PC and set them in hPanel. Keep `BACKUP_KEY` in your password manager too.
   - `BACKUP_KEY`: `node -p "crypto.randomBytes(32).toString('base64')"`
   - `JOBS_TOKEN`: `node -p "crypto.randomBytes(32).toString('base64url')"`
2. After it, in hPanel's File Manager, make a file outside `public_html`, such as `/home/<account>/.erp-jobs-header`, with one line: `Authorization: Bearer <JOBS_TOKEN>`. Set its permissions to 600.
3. Add a cron job for 02:15 UTC every night: `curl -fsS -m 115 -X POST -H @/home/<account>/.erp-jobs-header https://<site>/api/jobs/daily`
4. The next morning, check that `job_runs` has a `succeeded` row and `STORAGE_DIR/backups/db` has the night's file.
5. For the demo (T24d), add a second cron job, every 10 minutes (`*/10 * * * *`), with the same header file: `curl -fsS -m 115 -X POST -H @/home/<account>/.erp-jobs-header https://<site>/api/jobs/demo-cleanup`. It answers with how many demo companies it deleted. The two jobs share a limit of 10 calls an hour, and use 7.

## 12. Data model and COMPLIANCE.md

- **`retired_workspaces`:** a workspace address's skeleton and the date it frees up. It isn't personal. Identity's availability check reads it.
- **`invitations.invited_by`** can be empty from T28 (migration 0011). When the person who sent an invitation is deleted, the invitation stays and still works, from "someone no longer at <company>". Without it, deleting an Owner who had invited anyone would fail on the foreign key.
- **`job_runs`:** see §11.
- **COMPLIANCE.md** gains rows for both, for `company_profiles` (SPEC-company) and `notifications` (SPEC-notifications), a retention line per kept record type, and the backups: what they hold, where, how they're encrypted, and 30 days.

## 13. Rate limits (RATE-1)

| Route | Limit |
|---|---|
| Exports | 10 per hour per company |
| Person deletions | 20 per hour per company |
| Company deletion | Re-authentication's own limit (10 per 15 minutes per session) |
| The job trigger | 10 per hour per IP |
| Staff notice through an invitation link | Invitation lookup's limit (10 per 15 minutes per IP) |

## 14. Threat model (GEN-1)

**Where untrusted data enters:** the export and deletion requests (IDs, the typed confirmation), every module's stored data as it's written into CSV, the invitation token on the notice, the job trigger's token, and backup files given to the restore script.

**What's worth stealing or breaking:** the whole company's data in one file; the ability to erase people or a company; the backups; the legal records the company must keep.

| STRIDE | Abuse | Defence | Test |
|---|---|---|---|
| Spoofing | A stolen Owner session downloads everything | A fresh 2FA code, the rate limit, the security log, and an email to every Owner | No export without a fresh code; the email goes out |
| Spoofing | Guessing the job trigger's token | 32 random bytes, a constant-time check, 404 on any failure, the rate limit, a logged failure | A wrong token and no token both get 404 and a log line |
| Tampering | Deleting another company's person by ID | The scoped data layer (TEN-1) | The tenancy sweep covers every privacy route |
| Tampering | A crash halfway through a deletion | One transaction; files after the commit; the orphan sweep | A handler that throws leaves every table unchanged |
| Tampering | An altered backup file | AES-256-GCM's authentication tag, checked over the whole file before anything is read from it | The restore refuses a changed byte, before it connects |
| Denial of service | The daily job locks rows people are using | It deletes by primary key, and retries on a clash | Every step finishes while a live row in its table is held |
| Denial of service | The daily job started twice, or over and over | The token, a database lock, 10 calls an hour per IP | A second call gets 409; the 11th gets 429 |
| Repudiation | "I never deleted anyone" | The security log, and the Owners' emails | Each event is written |
| Information disclosure | An export with another company's rows, or a credential | Every handler reads through the company's scope; credentials are left out by name | The export of company A has no B data, and no hash, key, code or token |
| Information disclosure | A formula in a customer's name runs in Excel | The leading `'` (§5.2) | Each of `= + - @`, tab and CR is defused |
| Information disclosure | A backup read off the disk | Encrypted, with a key that's not in the database or the backups; not web-served | The file holds no plaintext; the post-deploy probe can't fetch it |
| Information disclosure | A deleted company's address taken over | Reserved for 90 days | Sign-up refuses it until then |
| Denial of service | Exports or deletions in a loop | The rate limits; exports streamed, not stored | The 11th export in an hour gets 429 |
| Elevation of privilege | A Manager or Employee exporting or deleting | `privacy:export` and `privacy:delete` are the Owner's | 403 for both, logged |
| Spoofing | Guessing invitation tokens through the notice instead of the lookup | The lookup's counter, shared; 410 whatever the reason; logged without the token | The two routes together get 429 on the 11th try; an unknown and an expired token both get 410 |
| Information disclosure | The notice showing ID numbers, or another company's details | It reads only the address, privacy contact and state, never the encrypted columns, through the member's own company scope | The notice has no org. number or VAT ID; the tenancy sweep covers it |
| Elevation of privilege | An Owner deleting themselves and the company by accident | Not yourself through person deletion; the company only through §7's three steps | Refused |

## 15. GEN-2 items and the exception

**For approval with this spec:**
1. **Deleting accounts:** an Owner deletes a member's account, and deleting the company deletes every member's account.
2. **The job trigger** (§11, option A): a route opened by a token instead of a session, with no CSRF check.
3. **New environment variables:** `BACKUP_KEY` and `JOBS_TOKEN`, required in production (SEC-2). You set them in hPanel, and keep `BACKUP_KEY` in your password manager too.
4. **The new rate limits** in §13.

**The exception to record in security_Rules.md's Exceptions table:**
- **DB-5 against LOG-4.** DB-5 says a deletion removes a person from every table. LOG-4 keeps the security log unchangeable for 90 days, and its database triggers refuse earlier deletes.
- **What happens:** a deleted person's entries stay until they're 90 days old, holding their former ID, IP, browser and a masked email. Nothing in the app links that ID to a name any more.
- **Why it's allowed:** the legitimate interest in keeping the service secure (Art. 6(1)(f)), for a short, fixed time. ERP System's privacy notice says so.
- **Review:** at security pass 4, before V1 is called done.

## 16. Tests

- **Unit:** the ZIP writer (archives that `unzip -t` accepts on CI's Linux, with the right CRCs); CSV quoting and formula defusing; the manifest's hashes; the backup's encryption and its refusal of a changed byte; the retention steps' dates.
- **API, with the real database:**
  - every table belongs to a handler, and every column is in COMPLIANCE.md
  - exports for a member and for the company: what's in them and what never is; another company's data never appears; a fresh code needed; the Owners' email
  - a person's deletion: every outcome in §6 against the real rows; one transaction (a handler made to fail leaves everything); not yourself; signed out everywhere; the email free again
  - the company's deletion: no rows left for it in any table, its folder gone, the members emailed first, the address reserved, and other companies untouched
  - the backup and restore round trip; the retention job's deletions; the job trigger's token
  - every route with every role, and the tenancy sweep
- **Browser (Playwright):** an Owner exports an employee and opens the ZIP's list; deletes them after reading what's kept; exports the company and deletes it, landing on the sign-in page. The staff notice in SV and EN, then DE and EN. The three legal pages in four languages, with axe-core passing and no CSP violations.
- **Measured:** the demo company's full export finishes in under 5 seconds.

## 17. Project structure

```
src/server/modules/privacy/      the registry, export (zip.ts, csv.ts), erasure, company deletion, routes
src/server/jobs/                 daily.ts (the runner), routes.ts (its trigger), backup.ts, backup-file.ts (the encryption), restore.ts, retention.ts
scripts/db-restore.ts            pnpm db:restore
src/client/modules/privacy/      the export and deletion pages, the staff notice
src/client/legal/                the three legal pages (no React), built with the website
src/shared/jurisdiction/         + the German states' data protection authorities, and IMY
```

## 18. Boundaries

- **Always:** a fresh code for every export and deletion; show what's kept before deleting; one transaction per deletion; defuse formulas in every CSV; encrypt every backup; declare every new table in a handler.
- **Ask first:** an off-site copy of the backups (a new third-party service), keeping anything longer than this spec says, a new kind of record kept for the law, or letting anyone but Owners export.
- **Never:** export a credential; change a record the law requires to keep unchanged; store an export on the server; put a backup where the web can reach it.

## 19. Not in V1

- Exports built in the background for companies too big for one request.
- Restoring one company from a backup.
- Off-site backups, which would need a third-party service (GEN-2).
- An Impressum per company, until companies have public pages (already deferred by SPEC-website).
- Owners editing their staff notice's text.
- People exporting or deleting their own data without their Owner.

## 20. Open questions

All three were decided on 2026-12-20, with the recommendations.

1. **The job trigger:** option A (§11), confirmed on the real plan in T30 (2026-12-21).
2. **The quarterly restore test:** a dated line in todo.md after each test, naming the next quarter's date.
3. **The legal pages' languages:** all four, like the website, with the English version applying if they differ.

## 21. Changes to app.md (made on approval)

- **privacy:** the legal pages line becomes ERP System's own pages plus the staff notice (§8). A new line: the Owner can delete the company (§7).
- **Deferred (§13):** the items in §19.

## 22. Acceptance criteria (app.md §5, privacy)

- [x] **Legal pages:** ERP System's privacy notice, imprint and terms, in four languages, linked from the website's footer. Each company's staff notice, in its country's language and English, filled from its profile. (T29)
- [x] The Owner can export all data about one customer, one employee, or the whole company as a ZIP of JSON and CSV files (GDPR Art. 15 and 20). (T28; a customer's with T32)
- [x] The Owner can delete a customer or employee after re-authenticating. Personal data is erased, and records that must be kept are anonymised and kept for the country's retention period (DB-5). (T28; a customer's with T32. The first records the law says to keep came with T42 and T43: they stay unchanged, as §4 says.)
- [x] The Owner can delete the company after the export step and re-authenticating. Every member is told, and its address is reserved for 90 days. (T28)
- [ ] A nightly database dump and a copy of uploaded files are kept for 30 days outside the web folder, alongside Hostinger's own backups. One restore has been tested (DB-4). (Built in T30; open until a real nightly backup from Hostinger has been restored.)
- [x] A daily job deletes data past its retention period, for example security logs after 90 days (LOG-4). (T30)
