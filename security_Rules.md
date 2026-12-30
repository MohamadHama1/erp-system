# Security Rules

These rules apply to every change in this project: code, configuration, dependencies and deploys. They are requirements, not suggestions. If a rule can't be met, stop and get the owner's approval before going around it, and write the exception in [Exceptions](#exceptions).

- **Project:** Business (full web app, Node.js on Hostinger shared hosting)
- **Live target:** `upright-darksalmon-hummingbird-32.hostingersite.com`
- **Compliance goals:** GDPR, ISO 27001, SOC 2, HIPAA (see [Compliance mapping](#compliance-mapping))
- **Last updated:** 2026-12-11 (security pass 1, at Checkpoint C)

The stack isn't chosen yet, so the rules are written to work with any framework. Once it is, each rule gets its library or setting filled in (for example "validation: Zod").

## How to use this file

1. **Before building a feature:** write its threat model (rule GEN-1) and list which rules it touches.
2. **While building it:** meet every rule it touches. Each rule ends with a **Done when** line, and that line is the acceptance test.
3. **Before merging or deploying:** every Done when line for the touched rules has a passing test or a recorded manual check.
4. **Nothing deploys to Hostinger** while a Critical rule is failing.

Severity: **Critical** means it blocks a deploy. **High** must be fixed before launch. **Medium** must be fixed within the release it was found in.

---

## 0. General

**GEN-1 · Threat model every feature (High).** Before writing code for a feature, note:
- where untrusted data enters it (forms, URLs, uploads, webhooks, third-party APIs, AI output)
- what's worth stealing or breaking
- how it could be abused, using STRIDE: spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege

Each abuse case becomes a test.
*Done when:* the feature's PR or notes include the threat model, and each abuse case has a test.

**GEN-2 · Ask the owner first** before any of these:
- adding or changing a login flow
- storing a new kind of personal, payment or health data
- adding a third-party service
- changing CORS, rate limits or upload rules
- granting admin rights

*Done when:* the approval is recorded in the PR or the commit message.

**GEN-3 · Never:**
- commit secrets
- log passwords, tokens or full card numbers
- trust client-side checks as security
- turn off security headers
- put user data into `eval()` or `innerHTML`
- keep auth tokens in `localStorage`
- show stack traces to users

**GEN-4 · No health records (PHI) on Hostinger (Critical).** Hostinger offers no HIPAA business associate agreement. Any feature that needs PHI must use a provider that signs one, and that needs the owner's approval first.
*Done when:* the data classification (DB-6) shows no PHI stored on Hostinger.

---

## 1. Authentication and passwords

**AUTH-1 · Use proper, proven authentication (Critical).** Use a maintained auth library or the framework's built-in auth. Never write your own crypto or token formats. Every page or route that isn't explicitly public requires a logged-in user, checked on the server.
*Done when:* a list of public routes exists, and a test proves every other route returns 401 or redirects to login without a session.

**AUTH-2 · Hash every password (Critical).**
- Hash with **Argon2id** (memory 19 MiB, 2 iterations, parallelism 1, the OWASP minimum). If Argon2id isn't available, use bcrypt with cost ≥ 12.
- Never store a password in plain text or with reversible encryption, and never log it.

*Done when:* a test reads a stored user row and finds an `$argon2id$` (or `$2b$12$`) hash, and the log scan finds no passwords.

**AUTH-3 · Password policy (High).**
- At least 12 characters and up to at least 128.
- No forced symbols and no forced expiry.
- Reject passwords that appear in a known breached-password list.

*Done when:* tests show a password under 12 characters and a password from the breached list (e.g. `password1234`) are both rejected.

**AUTH-4 · MFA for admin and staff (Critical), optional for everyone else.** Use TOTP or passkeys, with one-time backup codes stored hashed.
*Done when:* an admin account can't reach admin pages without completing MFA.

**AUTH-5 · Don't reveal which accounts exist (High).** Login, signup and password reset give the same message and take about the same time whether or not the email is registered.
*Done when:* a test shows the responses for a known email and an unknown email are identical.

**AUTH-6 · Password reset links expire (Critical).**
- **Token:** 32 random bytes from a cryptographic source. Only its SHA-256 hash is stored.
- **Lifetime:** expires after **30 minutes** and works **once**.
- **Invalidation:** requesting a new link cancels older ones, and a successful reset signs out every other session.
- **Notification:** the user gets an email saying their password was changed.

*Done when:* tests show a used token, a token older than 30 minutes, and an older token after a new one was issued are all rejected.

**AUTH-7 · Email verification tokens** follow the same rules as AUTH-6, with a 24-hour lifetime (High).
*Done when:* tests show an expired or reused verification token is rejected.

---

## 2. Sessions, cookies and CSRF

**SES-1 · Secure session cookies (Critical).**
- Flags: `HttpOnly`, `Secure`, `SameSite=Lax` (`Strict` for admin), `Path=/`, no `Domain`, and the `__Host-` name prefix.
- Auth tokens never go in `localStorage` or `sessionStorage`.

*Done when:* a test reads the `Set-Cookie` header and finds every flag.

**SES-2 · Session lifetime (High).**
- **Users:** expire after 30 minutes idle or 12 hours total.
- **Admins:** expire after 15 minutes idle or 8 hours total.
- **Rotation:** the session ID changes on login and whenever a user's role changes.
- **Logout:** destroys the session on the server, not just the cookie.

*Done when:* tests show an expired session is rejected, the session ID changes after login, and a session can't be reused after logout.

**SES-3 · CSRF protection (Critical).**
- Every request that changes data (`POST`, `PUT`, `PATCH`, `DELETE`) needs a valid CSRF token and an `Origin` header matching the site.
- `GET` requests never change data.
- Webhooks are exempt from CSRF tokens but must pass signature checks instead (INP-7).

*Done when:* tests show requests with a missing token, a wrong token, or another site's `Origin` all get 403.

---

## 3. Authorization, admin routes and tenancy

**ADM-1 · Deny by default (Critical).** Every route checks on the server both **who** the user is and **whether they may act on this exact record**. For example, `/orders/123` must belong to the logged-in user. Hiding a button or a URL doesn't count.
*Done when:* tests show user A gets 403 or 404 for user B's records on every resource type.

**ADM-2 · Lock down admin routes (Critical).**
- Admin pages and APIs sit behind one server-side guard that checks for the admin role and completed MFA.
- Admin routes are excluded from search indexing.
- Destructive admin actions such as deleting users, refunds or role changes require entering the password or MFA code again.

*Done when:* tests show a logged-out request, a normal user and an admin without MFA all fail on every admin route.

**ADM-3 · Least privilege (High).** Roles are an allowlist such as `user`, `staff`, `admin`. Nobody gets admin by default. Only an admin can change roles, and every change is logged (LOG-1).
*Done when:* a test shows a user can't change their own role through the API.


**TEN-1 · Tenant isolation (Critical).** Many companies share one installation (spec/SPEC-identity.md §4).
- Every company-owned row has a `company_id`.
- The server takes the company from the session, and the workspace in the URL must match it. It never takes it from the request body or query.
- All company-owned data goes through one scoped data layer, which adds `company_id` to every query, including counts, joins, updates and deletes.
- IDs are random, not sequential.
- A record from another company answers 404, the same as a missing one.

*Done when:* a test sweep signs in as a user of company A and, for every route and resource type, tries to read, list, count, change and delete company B's records by ID, by filter, and by putting B's workspace in the URL. Every attempt gets 404 with no B data in the response, and a session from A is refused on B's workspace.

---

## 4. Input, output and data handling

**INP-1 · Validate every form and request on the server (Critical).**
- Every route parses its input with a schema covering types, required fields, lengths, formats and allowed values.
- Unknown fields are rejected, and bad input gets a 422 with field errors.
- Request bodies are capped at 1 MB, except uploads (INP-5).
- Code after the check only uses the parsed value. Checks in the browser are for convenience only.

*Done when:* every route has a schema, and tests send a missing field, a field that's too long, the wrong type and an extra field, each getting 422.

**INP-2 · Block cross-site scripting (Critical).**
- Rely on the framework's automatic escaping.
- Never put user data into `innerHTML`, `dangerouslySetInnerHTML`, `v-html` or `eval`.
- If rich text is needed, clean it with an allowlist sanitizer (DOMPurify) on the server before saving.
- CSP blocks inline scripts (HDR-2).

*Done when:* a test saves `<script>alert(1)</script>` and `<img src=x onerror=alert(1)>` in every text field, and they display as plain text.

**INP-3 · Parameterized queries only (Critical).**
- All database access goes through parameterized queries or the ORM's query builder.
- No string-building of SQL from input.
- Dynamic column names (such as sort order) are picked from an allowlist.

*Done when:* a lint or grep check finds no SQL built with string templates from input, and a test stores `' OR 1=1 --` as plain text.

**INP-4 · Verify prices on the server (Critical).**
- The browser only sends product IDs, quantities and coupon codes. The server looks up prices, discounts, tax and shipping from the database and calculates the total.
- Quantities are whole numbers within set limits.
- An order counts as paid only after the payment provider's signed webhook confirms the amount and currency (INP-7).

*Done when:* tests show a request with a changed price, a negative quantity or a fake coupon can't change what's charged.

**INP-5 · Restrict file uploads by type and size (Critical).**
- **Allowed types:** JPEG, PNG, WebP and PDF, checked by the file's actual content (magic bytes), not its name or the declared type. Adding any other type needs the owner's approval (GEN-2).
- **Size limits:** 5 MB per file and 10 files per request.
- **Storage:** files get random names and are stored outside the public web folder, or in private storage.
- **Serving:** files are served with the correct type, `X-Content-Type-Options: nosniff` and `Content-Disposition: attachment` (except approved images).
- **No SVG, HTML or executable files.**
- **Image metadata:** location data and other metadata are removed from images.

*Done when:* tests show a 6 MB file, an `.exe` renamed to `.png`, an SVG and a PDF with a fake extension are all rejected, and an uploaded image comes back without location data.

**INP-6 · Safe server-side fetching (High).** Any URL the server fetches because a user supplied it must be on an allowlist, use HTTPS, and not resolve to a private or internal address. Redirects are not followed.
*Done when:* a test shows `http://127.0.0.1`, `http://169.254.169.254` and a private-range address are refused.

**INP-7 · Verify webhooks (Critical).** Payment and other webhooks must pass the provider's signature check and timestamp tolerance, and are processed only once.
*Done when:* tests show an unsigned, wrongly signed or replayed webhook is rejected.

**INP-8 · Treat AI output as untrusted (High, if AI features are added).** Model output is validated and escaped like user input. It never goes into SQL, a shell, file paths or HTML unescaped. No secrets or other users' data go into prompts.
*Done when:* a test shows AI output containing HTML or SQL is stored and displayed as plain text.

---

## 5. HTTPS, headers and CORS

**HDR-1 · Enforce HTTPS (Critical).**
- Hostinger's SSL certificate and HTTP→HTTPS redirect stay on.
- The app also sends `Strict-Transport-Security: max-age=31536000; includeSubDomains`. Add `preload` only once the final domain is set.
- All calls to outside services use HTTPS.

*Done when:* `http://` returns a 301 to `https://`, and every HTTPS response carries the HSTS header.

**HDR-2 · Security headers on every response (Critical).**

| Header | Value |
|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'nonce-{random}'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` (allow only what a feature needs) |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `X-Powered-By` | removed (it currently reveals `PHP/8.3.37`) |

Loosen the CSP only for a named, approved third party, and only for that one source.
*Done when:* an automated header check on the deployed site finds every header with these values.

**HDR-3 · Restrict CORS (Critical).** The default is same-origin only, with no CORS headers at all. If another origin truly needs access, list its exact origin in an environment variable. Never use `*` together with cookies or credentials, and allow only the methods it needs.
*Done when:* a test shows a request from an unlisted origin gets no `Access-Control-Allow-Origin` header.

---

## 6. Rate limiting

**RATE-1 · Add rate limiting (Critical).** Limits are counted per IP and, where it applies, per account. Counters live in a shared store such as the database, not in app memory, because Hostinger may run more than one process.

| Endpoint | Limit |
|---|---|
| Login, MFA check | 10 tries per 15 min per IP. After 5 failures on one account, slow down progressively and email the owner of the account. |
| Password reset request | 3 per hour per email, 10 per hour per IP |
| Signup | 5 per hour per IP |
| Starting a demo (T24d, approved 2026-12-14) | 3 per hour per IP, and 50 demo companies at once |
| File upload | 20 per hour per user |
| Everything else | 100 per minute per IP. Built static files aren't counted (see Exceptions). |

Over the limit, the app returns 429 with `Retry-After`. Every limit hit is logged (LOG-1).
*Done when:* a test shows the 11th login try within 15 minutes gets 429, and the counter survives an app restart.

---

## 7. Secrets, environment and configuration

**SEC-1 · Hide API keys (Critical).**
- Secrets live only in environment variables, set in hPanel for production and in a local `.env` for development.
- `.env*` files are in `.gitignore`. `.env.example` is committed with placeholder values only.
- Secret keys never reach the browser. Anything that needs a secret key goes through the server.
- Frontend env variables (`VITE_`, `NEXT_PUBLIC_` and similar) hold only values that are safe to publish.

*Done when:* a search of the built frontend files finds no secret values, and `git ls-files` shows no `.env` file.

**SEC-2 · Check environment variables at startup (Critical).** The app checks every required variable against a schema when it starts, and refuses to start if one is missing, empty or invalid. Development and production use different keys.
*Done when:* a test shows starting with a required variable missing fails with a clear message that doesn't print the value.

**SEC-3 · Debug off in production (Critical).**
- `NODE_ENV=production`.
- No stack traces, debug pages or debug routes. Users see generic error pages, and details go to server logs only.
- Source maps are not served publicly.
- Logging is at `info` level or quieter.

*Done when:* a test shows a forced error on the deployed site returns a generic message with no file paths or stack, and `*.map` files return 404.

**SEC-4 · No exposed files (Critical).**
- Only the build output is deployed.
- These all return 403 or 404:
  - `.git`, `.env`, `.htaccess`
  - backups, `*.sql`, `*.zip`, `*.log`
  - `package.json`, `composer.json`
  - source maps and config files
- Directory listing is off (`Options -Indexes`).
- Hostinger's `default.php` placeholder is removed on the first deploy.

*Done when:* a scripted probe of that list against the deployed site gets only 403 or 404.

---

## 8. Database

**DB-1 · Lock down the database (Critical).**
- The database accepts no remote connections. Hostinger's remote connection list stays empty, except one fixed IP if the owner approves it.
- The app connects as a user that can only read and write data.
- A separate user with schema rights is used only for migrations.
- Neither user is the hosting account's main user.

*Done when:* the remote connection list is empty, and the app's database user can't run `DROP TABLE` or `GRANT`.

**DB-2 · Strong, unique credentials (Critical).** Database passwords are at least 32 random characters, stored only in environment variables, and changed if anyone who knew them leaves.
*Done when:* the credentials aren't in the repo, and `.env.example` holds only placeholders.

**DB-3 · Encrypt sensitive fields (High).** Sensitive personal data (as classified in DB-6) is encrypted in the app with AES-256-GCM before it's saved. The key lives in an environment variable and never sits in the database.
*Done when:* a test reads the raw database row and finds ciphertext for every sensitive field.

**DB-4 · Backups and restores (High).** Daily backups (Hostinger's plus an app-level export), kept for 30 days. A restore is tested at least every quarter.
*Done when:* the date and result of the last restore test are recorded in the [Report](#report).

**DB-5 · Only the data that's needed (High, GDPR).**
- Every personal-data field has a stated purpose and a retention period.
- Users can export and delete their data, and deletion also covers caches and copies.
- Personal data in backups ages out with the backup retention.

*Done when:* tests show an export contains all of a user's data, and a deletion removes it from every table.

**DB-6 · Data classification (High).** A table in `COMPLIANCE.md` lists every stored field as non-personal, personal, or sensitive (health, financial, ID numbers), with its purpose and retention.
*Done when:* every column in the schema appears in the table.

---

## 9. Logging suspicious activity

**LOG-1 · Log security events (Critical).** Write them as structured JSON with these fields:
- UTC timestamp
- event name
- user ID
- IP
- user agent
- request ID
- outcome

Events:
- login success and failure
- MFA failure
- lockouts and rate-limit hits
- password reset requested and used
- role and permission changes
- admin actions
- CSRF failures
- authorization failures (403)
- rejected uploads
- webhook signature failures
- repeated validation failures from one IP

*Done when:* a test triggers each event and finds a matching log line.

**LOG-2 · Never log secrets or sensitive data (Critical).** No passwords, tokens, session IDs, full card numbers, health data or full request bodies. Emails are masked, for example `m***@domain.com`.
*Done when:* a scan of the test-run logs for test passwords, tokens and session IDs finds none.

**LOG-3 · Alerts (High).** Email the owner when:
- one IP has 20 or more failed logins in 5 minutes
- any admin role changes
- an admin logs in from a new country or device
- 5xx errors spike

*Done when:* a test sends each alert to a test inbox.

**LOG-4 · Protect the logs (High).** App users can't read or change them. Admins can read the audit log but can't edit or delete it. Logs are kept for 90 days.
*Done when:* a test shows an attempt to delete or edit an audit entry through the app fails.

---

## 10. Dependencies

**DEP-1 · Update vulnerable dependencies (Critical).**
- Run the package manager's audit (`npm audit` or the equivalent) against the committed lockfile before every deploy and weekly.
- No reachable critical or high findings may ship.
- Never run `npm audit fix --force` automatically. Read the changelog and test each upgrade.
- Hostinger's own vulnerability scan of the deployed Node.js app is checked too.
- Any deferral is recorded with a reason and a review date.

*Done when:* the latest audit output is attached to the deploy record with zero unmitigated critical or high findings.

**DEP-2 · Remove unused packages (Medium).** Run an unused-dependency check (knip or depcheck) before every release, and remove whatever isn't used.
*Done when:* the check reports no unused dependencies.

**DEP-3 · Supply chain (High).**
- One lockfile and one package manager, with the manager's version pinned.
- Install scripts are blocked by default and allowed only per package.
- Any new dependency is checked before it's added: who maintains it, when it was last released, how many downloads it has, whether the name is a typo of a popular package, and what it pulls in.

*Done when:* CI installs with the frozen lockfile and scripts disabled, and every new dependency has a short review note in its PR.

---

## 11. Git and leaked secrets

**GIT-1 · Scan Git history for leaked secrets (Critical).**
- Run gitleaks or an equivalent on the full history before the first push to any remote, as a pre-commit hook, and in CI on every push.
- If the repo is on GitHub, turn on GitHub secret scanning and push protection.

*Done when:* the full-history scan reports zero findings, or every finding is handled under GIT-2.

**GIT-2 · Revoke and replace leaked keys (Critical).** Treat a leaked secret as compromised the moment it reaches a remote. Work through these steps in order:
1. The owner revokes or rotates the key in the provider's dashboard. Claude never enters keys into provider sites.
2. Put the new key in hPanel's environment variables and redeploy.
3. Check the provider's logs for misuse since the leak.
4. Remove it from Git history (`git filter-repo`), only after it has been rotated.
5. Record it in the [Report](#report). If personal data may have been exposed, the GDPR 72-hour breach clock (Art. 33) has started, so tell the owner at once.

*Done when:* the old key is confirmed revoked, the app works with the new one, and the incident is recorded.

---

## 12. Review, testing and reporting

**REV-1 · Full security review (Critical).** Before launch, before every major release, and at least once a year, walk through every rule in this file plus a code review focused on security. Recommended before launch: an external penetration test (SOC 2 and ISO 27001 auditors expect regular testing).
*Done when:* the review is recorded in the [Report](#report) with its date, findings and fixes.

**REV-2 · Test every fix (Critical).**
- Every Done when line has an automated test where possible, using unit and integration tests plus Playwright for the browser. The rest are written up as manual checks.
- Every security fix comes with a test that fails before the fix and passes after it.
- Header, HTTPS and exposed-file checks run as a script against the deployed site after each deploy.

*Done when:* CI runs the security test suite on every change, and it passes.

**REV-3 · Report (High).** After each review or deploy, update the [Report](#report) with each rule's status, its evidence and the date.

---

## Compliance mapping

This maps the rules to the controls each framework expects. Following these rules covers the technical side only. SOC 2 and ISO 27001 also need company policies and an external audit.

| Rules | ISO 27001:2022 Annex A | SOC 2 (Common Criteria) | GDPR |
|---|---|---|---|
| AUTH-1…7 | 5.17, 8.5 | CC6.1 | Art. 32 |
| SES-1…3 | 8.5, 8.26 | CC6.1, CC6.6 | Art. 32 |
| ADM-1…3 | 5.15, 5.18, 8.2, 8.3 | CC6.1, CC6.3 | Art. 25, 32 |
| TEN-1 | 5.15, 8.3 | CC6.1, CC6.3 | Art. 25, 32 |
| INP-1…8 | 8.26, 8.28 | CC6.6, CC6.8 | Art. 32 |
| HDR-1…3 | 8.20, 8.24 | CC6.7 | Art. 32 |
| RATE-1 | 8.6, 8.26 | CC6.6 | Art. 32 |
| SEC-1…4 | 8.9, 8.12, 8.24, 8.31 | CC6.1, CC8.1 | Art. 32 |
| DB-1…6 | 8.3, 8.10, 8.13, 8.24 | CC6.1 | Art. 5(1)(c),(e), 17, 20, 25, 32 |
| LOG-1…4 | 8.15, 8.16 | CC7.2, CC7.3 | Art. 33 |
| DEP-1…3 | 8.8 | CC7.1 | Art. 32 |
| GIT-1…2 | 8.4, 5.24–5.26 | CC7.4 | Art. 33, 34 |
| REV-1…3 | 8.25, 8.29, 8.32 | CC8.1 | Art. 32(1)(d) |
| GEN-4 | n/a | n/a | Art. 9 (HIPAA: needs a BAA; Hostinger has none) |

---

## Exceptions

Any rule that is deliberately not met goes here, with the owner's approval.

| Rule | What's different | Why | Approved by | Review date |
|---|---|---|---|---|
| RATE-1 | The hello-world site deployed in T05 has no rate limiting | The limiter needs the database store from T07 and T08. The site has only a health check and static files, with no inputs, logins or data. Security headers (HDR-1, HDR-2) were added before the deploy. | Owner, 2026-11-28 | **Closed in code 2026-11-29 (T08).** The live site still runs the T05 build until the next deploy, which brings the limiter. |
| AUTH-4 | Backup codes are stored encrypted with a dedicated AES-256-GCM key (derived from `COOKIE_SECRET`), not hashed. Applies from T20. | Better Auth's 2FA plugin decrypts the stored codes to compare them, so hashed storage isn't possible with it (spec/SPEC-identity.md §3). The codes work once each, the key lives only in the environment, and the per-account 2FA lockout still applies. | Owner, 2026-11-29 | When Better Auth supports hashed backup codes, or 2027-11-29 |
| AUTH-4 | The Owner of a demo company (spec/SPEC-website.md §9) signs in without 2FA. In use since T24d (2026-12-30). It covers signing in only: whatever needs a fresh code (ADM-2) is refused in a demo. | The demo company is a throw-away copy of fictional data, deleted after 2 hours. Its Owner has no password and an address nobody can receive, so the account can't be signed in to any other way. No email leaves a demo company, its account settings can't be changed, its session works only in that workspace, and starting a demo is rate limited (RATE-1). | Owner, 2026-12-14 | Checked when T24d was built (2026-12-30): each of these holds, with a test. Next: 2027-12-14 |
| RATE-1 | The general limit doesn't count an exact GET or HEAD for a file that exists in the built client (`/assets/*`, `/theme-init.js`, `/favicon.svg`). The HTML page, the API, missing files, dotfiles, other methods and any other spelling of a path still count. | One page load is about 8 requests, and each counted request is a database write, so a small office sharing one IP could hit 100 a minute in normal use. Built files are fixed at startup, cheap to serve and cached by the browser, and counting them protects nothing. | Owner, 2026-11-29 | When `identity` adds logins (their own stricter limits still apply), or 2027-05-29 |
| DB-5 | When a person or a company is deleted (spec/SPEC-privacy.md §6, §7), their security log entries aren't deleted with them. They stay until they're 90 days old, then go as usual. They hold the person's former ID, IP, browser and a masked email, and nothing in the app links that ID to a name any more. Applies from T28. | LOG-4 keeps the security log unchangeable for 90 days, and its database triggers refuse earlier deletes, so an attacker can't erase their tracks by deleting an account. Keeping it a short, fixed time rests on the legitimate interest in keeping the service secure (GDPR Art. 6(1)(f)), and ERP System's privacy notice says so. | Owner, 2026-12-20 | Security pass 4, before V1 is called done |

---

## Report

The newest pass comes first. A rule's status here is its status at that pass.

### Security pass 3: Checkpoint G, after `sales` and `finance` (2026-12-26)

**Scope:** every rule, checked against `main` at `7934ad4` (everything up to T51) plus this pass's fixes. The focus is money, PDFs and uploads. Each Done when line, and each abuse in the threat models of SPEC-sales, SPEC-calendar and SPEC-finance, was matched to the test that proves it. The live checks (HTTPS, headers, exposed files, debug mode) still belong to pass 2, before the first deploy.

**What was attacked,** besides running the tests:
- **Totals:** 300,000 made-up documents were added up a second time with separate code, for both countries and on days before and after a VAT change. So were 300,000 amounts with the VAT inside. None differed.
- **Amounts:** 24 ways to write a number (below zero, fractions, `1e21`, `1e999`, text, lists and more) in four fields. Each was refused, or was a whole number within its limits. The largest invoice there can be came out right to the cent, in the app and in its PDF.
- **Uploads:** more than 9 million damaged pictures and PDFs. None crashed the check. A separate parser went through 888,631 damaged pictures that were accepted, and found no part in them that isn't on the list of what's kept. Text that was put inside the drawing data itself stays there: it's part of the picture, and nothing runs it.
- **At the same moment:** uploading, deleting, approving, rejecting, saving, issuing and paying, against each other, 12 times each. One always won and the other was refused, and no file, number or line was left over.
- **Every route's input:** the schemas of all 137 routes, field by field, for a text, list or number without a limit.

**Found and fixed in this pass** (each with a test that failed before the fix):

| # | Rule | Gap | Fix |
|---|---|---|---|
| 1 | INP-1 | Five routes that delete something (a project, a task, an appointment, an invitation and a session) ignored a body sent to them, instead of refusing it. Pass 1's sweep only looked at `POST`. | They refuse one with 422. The sweep in `access.db.test.ts` now covers every route that changes something. |
| 2 | INP-1 | The time a change started from (`updatedAt`), and the security log's `from` and `to`, had a format but no longest length. 900,000 digits after the second were accepted. | At most 30 characters. A new sweep fails for any text or list without a limit and any number that needn't be whole, in every route. It was checked by taking three limits away. |
| 3 | INP-5 | A picture could have any number of parts. A 5 MB file with 1.3 million empty ones took the server half a second and 290 MB of memory. | At most 1,000 parts, and 100 scans in a JPEG. The same file is now refused in about a millisecond. |
| 4 | LOG-1 | The security log said who issued an invoice and when, but not which one. Paying and cancelling did say. | It keeps the invoice's ID, and still no number, name or amount. |

**No way in was found:** none of the four let anyone see, change or take something that isn't theirs. The third is the only one that could do harm: someone signed in could slow the server down for a moment, 20 times an hour. No version with these pages has been deployed.

**Proofs that were missing and are now written:** script, formula and SQL text in an invoice and in an expense is stored as typed and found by the search (INP-2, INP-3). Both passed at once, so the code was broken on purpose to see whether they notice: they fail when text is stored changed, and when the search is built from strings. Lint refuses the second one too.

**Tests:** 5,384 unit and database tests, 299 browser tests and 4 website speed tests pass on this branch.

| Rule | Status | Evidence |
|---|---|---|
| GEN-1 | Pass | A threat model in the spec of every module built so far, with a test for each abuse |
| GEN-2 | Pass | Each approval is in chat.md, and each exception in the table above. This pass's tighter limit on uploads (#3) was approved with Checkpoint G. |
| GEN-3 | Pass | As in pass 1. Lint bans raw HTML and `eval`, and the browser stores nothing but display settings. |
| GEN-4 | Pass | No health records. A leave's type can say that someone is off sick, which is health data under the GDPR. It's encrypted, approved with T31, and isn't PHI (SPEC-staff §5.4). |
| AUTH-1 | Pass | `session.db.test.ts` compares the public routes with SPEC-platform §5.2, and every other route answers 401 without a session |
| AUTH-2, AUTH-3 | Pass | As in pass 1 |
| AUTH-4 | Pass, with the backup-code exception | As in pass 1. The demo exception wasn't in use yet at this pass (T24d came later, on 2026-12-30). |
| AUTH-5, AUTH-6, AUTH-7 | Pass | As in pass 1 |
| SES-1, SES-2, SES-3 | Pass | As in pass 1. Uploads, decisions and payments refuse a request without the CSRF token too. |
| ADM-1 | Pass | `access.db.test.ts` walks every route with every role. What a role may do with one expense or appointment is tested in its module. |
| ADM-2, ADM-3 | Pass | As in pass 1. Cancelling an invoice, bank details, exports and deletions need a fresh code. |
| TEN-1 | Pass | `tenancy.db.test.ts` fails for a route without an entry. It covers the PDFs and receipts too. |
| INP-1 | Pass (fixed, #1 and #2) | `access.db.test.ts`: every route has a strict schema with limits. Missing, too long, wrong-type and extra fields get 422 in each module's tests. |
| INP-2 | Pass | `e2e/xss.spec.ts` types script text into the text fields of every module and opens the pages that show it. The PDF draws it as text, and the export defuses formulas. |
| INP-3 | Pass | Lint bans SQL built from strings. Customers, staff, tasks, the calendar, sales and finance each store `' OR 1=1 --` as text. |
| INP-4 | **Pass, for the first time** | The schemas refuse a total, a net amount, a percentage, a number, a date of issue and a status from the browser. The server works them out, and the database refuses a change to an issued invoice (`invoices`, `quotes`, `invoice-lock` and `finance` tests). There are no coupons or online payments. |
| INP-5 | **Pass, for the first time** (fixed, #3) | A 6 MB file, an `.exe`, an SVG, an HTML page, a false PDF and files with a script after their end are refused, whatever type they say they are (`finance`, `company` and `logo-image` tests). A photo comes back without its position. Files have random names outside the public folder. Receipts and PDFs are encrypted. A PDF is only ever a download, and everything is sent with `nosniff`. One file a request. |
| INP-6, INP-7, INP-8 | Not applicable | The server fetches nothing over the web, for a user or by itself. No webhooks or AI features in V1. |
| HDR-1, HDR-2, HDR-3 | Pass locally | `headers.test.ts`. The live check is pass 2. A receipt is sent with an even stricter CSP. |
| RATE-1 | Pass | As in pass 1, and 20 uploads an hour for each person's receipts and each company's logo |
| SEC-1 | Pass | `check:bundle` finds none of the secrets in 494 built files |
| SEC-2 | Pass | As in pass 1 |
| SEC-3, SEC-4 | Pass locally | As in pass 1. The live probe is pass 2. |
| DB-1 | Pass locally. Open for production. | As in pass 1 |
| DB-2 | Pass | As in pass 1 |
| DB-3 | Pass | Ciphertext in the raw row or file for ID and VAT numbers, bank details, leave types, the seller's details on documents, PDFs, receipts, 2FA keys and backup codes, tested in each module |
| DB-4 | Built. Open for production. | Daily encrypted backups, kept for 30 days, and a restore that gives everything back (`backup.db.test.ts`, T30). The first real restore test comes after the first deploy. |
| DB-5 | Pass, with the security-log exception | `privacy.db.test.ts` and each module's `personal-data.db.test.ts`: an export has everything, and a deletion removes it from every table and folder, except what the law says to keep |
| DB-6 | Pass | `compliance.test.ts` fails for a column that isn't classified |
| LOG-1 | Pass (improved, #4) | Each event has a test that finds its log line |
| LOG-2 | Pass | The log scans, in every module. Failed queries keep their values out since Checkpoint F. |
| LOG-3, LOG-4 | Pass | As in pass 1. The nightly job deletes events after 90 days (T30). |
| DEP-1, DEP-2, DEP-3 | Pass | `pnpm audit` finds no known vulnerabilities, in production or development packages. GitHub has no open alerts. knip reports nothing unused. |
| GIT-1 | Pass | gitleaks over 167 commits, on every branch: no leaks. GitHub's secret scanning and push protection are on. |
| GIT-2 | Not needed | No leak found |
| REV-1 | Not yet | The full review is pass 4, before V1 is called done |
| REV-2 | Pass | Each of the four fixes has a test that failed before it |
| REV-3 | Pass | This entry |

### Security pass 1: Checkpoint C, after `identity` (2026-12-11)

**Scope:** every rule, checked against `main` at `ce9fbc2` (T18 to T24) plus this pass's fixes. Each Done when line was matched to the test that proves it, and each test named below was run. Where a test was missing, one was written, then checked by breaking the code on purpose and seeing it fail. The live checks (HTTPS, headers, exposed files, debug mode) belong to pass 2, before the next deploy.

**Found and fixed in this pass** (each with a test that failed against a deliberate breakage):

| # | Rule | Gap | Fix |
|---|---|---|---|
| 1 | AUTH-1 | No written list of public routes, so a new public route would pass unnoticed | SPEC-platform §5.2 lists the 16 public routes. `session.db.test.ts` fails if the app's public routes differ from it. |
| 2 | AUTH-5 | Same answers were tested, but not the same time. Sign-in relies on Better Auth hashing a password for unknown emails. | A timing test: an unknown email and a non-member must take 0.5 to 2 times as long as a wrong password. Measured: 28.4 ms and 32.5 ms against 29.6 ms. Skipping the hash made it a third, and the test failed. |
| 3 | INP-1 | Each module tests its own 422s, but nothing checked that every route has a schema | The route inventory keeps each route's schemas. `access.db.test.ts` checks that every route's address, query and body schema refuses unknown fields. Only five routes that read nothing go without one. It found three write routes with no body schema (2FA setup, new backup codes, resending an invitation), which ignored a body sent to them. They now refuse one with 422 (`noBody` in `validation.ts`). |
| 4 | INP-2 | No test saved script text in a text field, and nothing banned raw HTML in the pages | `e2e/xss.spec.ts` types `<script>` and `<img onerror>` into the company name, the Owner's name and a new member's name. Every page that shows them (sign-up, 2FA setup, the account menu, the invitation, members, the security log and the workspace's sign-in page) shows plain text, with no dialog, element or CSP violation. Lint now bans `dangerouslySetInnerHTML`, `innerHTML`, `insertAdjacentHTML` and `document.write`. |
| 5 | DB-6 | Nothing checked that every column is classified | `tests/compliance.test.ts` fails if a column isn't in COMPLIANCE.md §1, or the table names one that doesn't exist |

No vulnerability was found. Four gaps were missing proofs, and their checks passed once written. The INP-1 sweep found three routes that ignored a body instead of refusing it, which exposed nothing, since they never read it; they now refuse it. The INP-2 breakage was also caught by the CSP, which blocked the injected handler. After the fixes, 1,959 unit and database tests and 101 browser tests pass, with the coverage gate.

| Rule | Status | Evidence |
|---|---|---|
| GEN-1 | Pass | Threat models in SPEC-identity §14 (sign-up) and each "T18a" to "T24: design and threat model". Their abuse cases are tests in each module's `*.db.test.ts`. |
| GEN-2 | Pass | Each approval is in chat.md (the login changes in T19 to T23a, the limits in T08 and T19, DB-IP's data in T24) and in the Exceptions table |
| GEN-3 | Pass | gitleaks before each commit and in CI. LOG-2's log scans. Raw HTML and `eval` banned by lint. Sessions only in HttpOnly cookies. Generic errors (`app.test.ts`). |
| GEN-4 | Pass | COMPLIANCE.md §1 lists no health data |
| AUTH-1 | Pass (fixed, #1) | Better Auth. The app refuses to start if a route doesn't declare its access. Every non-public route answers 401 without a session (`session.db.test.ts`). |
| AUTH-2 | Pass | `$argon2id$` (19 MiB, 2 iterations, parallelism 1) read back from stored rows (`passwords.test.ts`, `signup.db.test.ts`). The log scans find no password. |
| AUTH-3 | Pass | Under 12 characters and `password1234` refused at sign-up, joining and reset (`passwords.test.ts`, the three route tests, and in the browser) |
| AUTH-4 | Pass, with the backup-code exception | 2FA for every role. Only the setup routes answer before it (`two-factor.db.test.ts`). An Owner without 2FA is refused on every admin route (`access.db.test.ts`). |
| AUTH-5 | Pass (strengthened, #2) | The same answers for known and unknown emails at sign-in, sign-up, reset and the workspace reminder (`session`, `signup`, `password-reset` tests) |
| AUTH-6 | Pass | `password-reset.db.test.ts`: used, 30-minute-old and replaced links refused. Every session ended. The email sent. |
| AUTH-7 | Pass | `signup.db.test.ts`: a reused link and a 24-hour-old link refused |
| SES-1 | Pass | `Set-Cookie` read in `auth.db.test.ts`: `HttpOnly`, `SameSite=Strict` for everyone (stricter than the rule), `Path=/`, no `Domain`, and `__Host-` and `Secure` in production |
| SES-2 | Pass | `session.db.test.ts`: idle (15 minutes for an Owner, 30 for others) and total (8 and 12 hours) limits, a new session ID at sign-in, and logout deleting the server's row. A role change or switch-off ends sessions (`members.db.test.ts`). |
| SES-3 | Pass | `csrf.test.ts`: a missing token, a wrong token and another site's `Origin` all get 403 |
| ADM-1 | Pass | `access.db.test.ts` walks every permission route with every role. `tenancy.db.test.ts` covers other companies' records. |
| ADM-2 | Pass | `access.db.test.ts`: logged out, a Manager, an Employee and an Owner without 2FA are refused on every admin route. `X-Robots-Tag: noindex`. Destructive actions need a fresh code. |
| ADM-3 | Pass | `access.db.test.ts`: nobody changes their own role, status or 2FA. Every role change is logged. |
| TEN-1 | Pass | `tenancy.db.test.ts`: reading, listing, counting, changing and deleting another company's records by ID, filter and workspace address all get 404. Scoped data layer enforced by lint. Random UUIDs. |
| INP-1 | Pass (strengthened, #3) | Zod on every route. Missing, too long, wrong-type and extra fields get 422 in each module's tests (`validation.test.ts` for the format). |
| INP-2 | Pass (fixed, #4) | React escapes text. Emails are plain text. |
| INP-3 | Pass | Lint bans SQL built from strings. `db.db.test.ts` stores `' OR 1=1 --` as text. |
| INP-4 | Not yet | No prices before `sales` (pass 3). `money.test.ts` covers the maths. |
| INP-5 | Not yet | No uploads before T27 (pass 3) |
| INP-6, INP-7, INP-8 | Not applicable | The server fetches no URL a user gives, and emails load no files or URLs. No webhooks or AI features in V1. |
| HDR-1, HDR-2, HDR-3 | Pass locally | `headers.test.ts`: every header on every response, and no CORS headers. The live check (`probe-live.sh`) is pass 2. The live site still runs T05's build, which passed on 2026-11-28. |
| RATE-1 | Pass | `session.db.test.ts`: the 11th sign-in in 15 minutes gets 429 with `Retry-After`. `rate-limit.db.test.ts`: the count survives a restart and fails closed. Every limit hit is logged. |
| SEC-1 | Pass | `pnpm check:bundle` in CI finds no secret values in the build. `repo-hygiene.test.ts`: no `.env` file tracked. |
| SEC-2 | Pass | `env.test.ts`: a missing or invalid variable stops the start, naming it and never its value. `OPS_ALERT_EMAIL` is now required in production. |
| SEC-3, SEC-4 | Pass locally | `app.test.ts`: generic errors. `check:bundle` finds no source maps. The live probe is pass 2. |
| DB-1 | Pass locally. Open for production. | `db.db.test.ts`: `erp_app` can't drop, truncate, alter, grant or create users. Hostinger gives each database one user with full rights: decided with the owner when the production database is created (app.md risks). |
| DB-2 | Pass | Database passwords are 40 random characters, only in `.env` and hPanel. `.env.example` holds placeholders (`repo-hygiene.test.ts`). |
| DB-3 | Pass | The TOTP key and backup codes are ciphertext in the raw row (`two-factor.db.test.ts`). No other sensitive data yet. |
| DB-4 | Not yet | No production data yet. Daily backups and a restore test come before real data. |
| DB-5 | Not yet | Export and deletion come in T28 (`privacy`) |
| DB-6 | Pass (strengthened, #5) | COMPLIANCE.md §1 |
| LOG-1 to LOG-4 | Pass | T24: each event has a test that finds its log line (`events.test.ts` and each module). Stored events, and triggers that refuse edits and early deletes (`security-log.db.test.ts`). Each alert sent to a test inbox (`alerts`, `sign-in-places` and `ops-alerts` tests). The log scans (LOG-2). |
| DEP-1 | Pass | `pnpm audit`, production and all dependencies: no known vulnerabilities. CI runs it on every change. |
| DEP-2 | Pass | knip reports nothing unused |
| DEP-3 | Pass | CI installs from the frozen lockfile with install scripts off. Every version is pinned (`repo-hygiene.test.ts`). |
| GIT-1 | Pass | gitleaks over all 80 commits on every branch: no leaks. Also before each commit and in CI. GitHub secret scanning and push protection are on. |
| GIT-2 | Not needed | No leak found |
| REV-1 | Not yet | The full review is pass 4, before V1 is called done |
| REV-2 | Pass | CI runs every test on every change. Every fix in this pass has a test that failed against a deliberate breakage. |
| REV-3 | Pass | This entry |

**Before the next deploy (pass 2):** set `OPS_ALERT_EMAIL` in hPanel; decide DB-1's production exception, and check that Hostinger allows the security log's triggers; then run `probe-live.sh` against the deployed site.

### Between passes

| Date | Rule | Gap | Fix |
|---|---|---|---|
| 2026-12-25, Checkpoint F | LOG-2 | **When a query failed, the log got the values it held.** Drizzle puts them in its error's message, and the app logged that message. Better Auth, the sign-in library, printed the same to the console: a failed session lookup showed the session ID. Pass 1's log scans missed it, because no query failed during them and they don't read the console. Nothing was exposed: no version with a database has been deployed. | Errors are logged without their values, in one place that covers every error the app logs, and Better Auth's lines go through it. Tests make real queries fail and look for the values (`logger.test.ts`, `db.db.test.ts`, `auth.db.test.ts`). They failed before the fix. |
| 2026-12-29, after T55 | ADM-1 | **A refused request could still be carried out if the caller hung up at the right moment.** A refusal waits a few milliseconds while its security event is stored. If the connection closed in that time, Fastify went on to the route. Someone signed in could so do what their role doesn't allow, in their own company: a test deleted a project as an Employee. Other companies' data stayed out of reach. For someone signed out, or without 2FA where it's needed, the route failed with an error. It has been there since T24, when refusals began to wait for the log. Passes 1 and 3 missed it, because no test hung up during a refusal. A line in GitHub's log of the browser tests gave it away. Nothing was exposed: no version with accounts has been deployed. | The access check never hands a refused request back to Fastify (SPEC-platform §5.2). Four tests hang up during a refusal: one on the real app with a database (`access.db.test.ts`), three on the check itself (`access.test.ts`). All four failed before the fix. The other checks before the routes (rate limits, CSRF, the daily job's token) were read and stop correctly. So do the refusals inside routes, such as a missing code. |
| 2026-12-30, Checkpoint H | DEP-1 | **A moderate advisory in `minimatch` 11.0.12** ([GHSA-p9q2-3w37-w9wr](https://github.com/advisories/GHSA-p9q2-3w37-w9wr), published that day): a file pattern made to be slow keeps the server busy for seconds. It comes with `@fastify/static`. The app can't be reached through it: `@fastify/static` uses it only when it lists the files itself, and the app has that turned off (`serve: false` in `static.ts`). DEP-1 stops a release for critical and high findings only. | Not fixed yet. The version that fixes it (11.0.25 or later) brings in a package the project doesn't have, so it needs the owner's word first. **Review date:** before security pass 2, and no later than 2027-01-31. |
| 2026-12-30, T24d | DEP-1 | **Two moderate advisories in `glob` 14.0.6** ([GHSA-c2rc-mfgr-7g6v](https://github.com/advisories/GHSA-c2rc-mfgr-7g6v) and [GHSA-hp5p-9wvv-f553](https://github.com/advisories/GHSA-hp5p-9wvv-f553)), the package between `@fastify/static` and `minimatch`: a rule to leave files out can be skipped. The app can't be reached through them, for the same reason: `@fastify/static` uses `glob` only when it lists the files itself, and that's turned off. | Not fixed yet. `glob` 14.0.9 fixes both and brings in no new package. It's best updated together with `minimatch`, with the same review date. |

### Earlier checks

**Notes from the first look at the live placeholder site (2026-11-28).** These are not test results. Fix them in the first deploy:

| Finding | Rule |
|---|---|
| SSL is active and HTTP→HTTPS redirects (301). OK. | HDR-1 |
| `Strict-Transport-Security` header is missing | HDR-1 |
| Only `Content-Security-Policy: upgrade-insecure-requests` is sent. Other security headers are missing. | HDR-2 |
| `X-Powered-By: PHP/8.3.37` reveals the server version | HDR-2 |
| `.env`, `.git/*` and `.htaccess` return 403. OK. | SEC-4 |
| Hostinger's `default.php` placeholder is public | SEC-4 |

| Date | Scope | Result | Evidence |
|---|---|---|---|
| 2026-11-28 | T05 deploy check, hello-world on Hostinger (not a full security pass) | **HDR-1, HDR-2, HDR-3, SEC-3, SEC-4 pass** live. RATE-1 is open as an approved exception until T08. The placeholder findings above are fixed: HSTS and all headers are present, `X-Powered-By` is gone, and `default.php` returns 404. | `scripts/probe-live.sh`: 35/35 checks passed. `pnpm audit --prod`: no known vulnerabilities. 57 unit/API tests and 2 Playwright tests pass. |
