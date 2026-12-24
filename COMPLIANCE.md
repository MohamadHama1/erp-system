# Compliance: data and controls

This file is the evidence side of [security_Rules.md](security_Rules.md). It lists every stored field (DB-6), the tables without `company_id`, and how the database is locked down (DB-1).

Update it in the same change as any schema change. A schema change isn't done until every new column is listed here.

**Last updated:** 2026-12-24 (T43: invoices)

---

## 1. Data classification (DB-6)

| Class | Meaning |
|---|---|
| **Non-personal** | Says nothing about a person |
| **Personal** | Identifies or relates to a person: name, email, IP address, user ID (GDPR Art. 4) |
| **Sensitive** | Health, financial account, ID numbers (GDPR Art. 9, plus anything that would be costly if leaked). Encrypted in the app (DB-3). |

| Table | Column | Class | Purpose | Retention |
|---|---|---|---|---|
| `rate_limit_counters` | `bucket` | **Personal (pseudonymised)**: a keyed HMAC hash of the client IP (IPv6 reduced to its /64), prefixed with the scope, e.g. `all:3f9a…`. The IP itself is never stored, and the hash can't be reversed without `COOKIE_SECRET` (T08, tested). | Counting requests per client to stop abuse (RATE-1). Legal basis: legitimate interest in keeping the service secure. | Until `expires_at`, at most minutes. Expired rows are deleted. |
| `rate_limit_counters` | `window_start` | Non-personal | Start of the counting window | Same row |
| `rate_limit_counters` | `hits` | Non-personal | Requests counted in the window | Same row |
| `rate_limit_counters` | `expires_at` | Non-personal | When the row may be deleted | Same row |
| `__drizzle_migrations` | `id`, `hash`, `created_at` | Non-personal | Which migrations have run (managed by Drizzle) | Kept for the life of the database |
| `users` | `id` | Personal (an identifier) | Links a person's account, memberships and sessions | As long as the account exists |
| `users` | `name` | Personal | Shown to colleagues and in emails | As long as the account exists |
| `users` | `email` | Personal | Signing in, and every email the app sends. Stored lowercased; unique | As long as the account exists |
| `users` | `email_verified` | Personal | Whether they followed a link sent to the address | Same row |
| `users` | `image` | Personal | A profile picture. Not used in V1 (always empty) | Same row |
| `users` | `email_language` | Personal (a preference) | The language of the emails the app sends this person: the one they last signed in with, or joined in (T24) | Same row |
| `users` | `two_factor_enabled` | Personal (account security) | Whether the person has confirmed an authenticator app. Until then, only the 2FA setup routes answer (AUTH-4) | Same row |
| `users` | `created_at`, `updated_at` | Personal | When the account was made and last changed | Same row |
| `accounts` | `password` | **Credential**: an Argon2id hash (AUTH-2), never shown, logged or exported | Checking the password at sign-in | As long as the account exists |
| `accounts` | `id`, `account_id`, `provider_id`, `user_id`, `created_at`, `updated_at` | Personal (identifiers) | Which sign-in method belongs to whom | Same row |
| `accounts` | `access_token`, `refresh_token`, `id_token`, `scope`, `*_expires_at` | Credential | For sign-in through another provider. **Not used in V1** (always empty) | Same row |
| `companies` | `id`, `slug`, `slug_skeleton`, `name`, `country`, `created_at` | Non-personal for a company. A sole trader's company name can be their own name, so it's treated as personal. | The workspace and its address | As long as the company exists |
| `memberships` | all columns | Personal | Who belongs to which company, with which role and status | Until the `privacy` module deletes the person (T28) |
| `signup_requests` | `email`, `owner_name`, `company_name`, `slug`, `country`, `language` | Personal | A sign-up waiting for its email to be confirmed | 24 hours: replaced by a new request, used up by the link, or cleared once expired |
| `signup_requests` | `password_hash` | **Credential**: already Argon2id-hashed (AUTH-2) | Becomes the account's password when the link is followed | Same row |
| `signup_requests` | `token_hash` | Credential: the SHA-256 hash of the link's token. The token itself is never stored (AUTH-7) | Matching the link when it's followed | Same row |
| `signup_requests` | `id`, `expires_at`, `created_at` | Non-personal | Housekeeping | Same row |
| `sessions` | `token` | **Credential**: the random session token. It's signed in the cookie, never logged (LOG-2) and never returned by the API. It isn't hashed in the database (SPEC-identity §3, "Known and accepted") | Finding the session for a request's cookie | Until logout, expiry (12 hours at most) or the cleanup job |
| `sessions` | `ip_address`, `user_agent` | Personal | Which device and network a session was opened from, for the person's own security and for investigating abuse. The IP comes from the server's own view of the client, never from a header the client sent | Same row |
| `sessions` | `id`, `user_id`, `company_id`, `expires_at`, `last_seen_at`, `created_at`, `updated_at` | Personal (identifiers and activity times) | Who is signed in to which workspace, and the idle and total limits (SES-2) | Same row |
| `sessions` | `reauthenticated_at` | Personal (an activity time) | When the session last confirmed a 2FA code again, for destructive actions within 5 minutes of it (ADM-2) | Same row |
| `two_factors` | `secret` | **Credential**: the TOTP key, encrypted by Better Auth with the derived auth key (XChaCha20-Poly1305, DB-3). Shown once as a QR code at setup; never shown again, logged or exported | Checking the codes from the person's authenticator app (AUTH-4) | As long as the account has 2FA |
| `two_factors` | `backup_codes` | **Credential**: the unused backup codes, as one list encrypted with AES-256-GCM and a key of its own (the AUTH-4 exception: Better Auth decrypts them to compare). Shown once when made; never shown again, logged or exported | Signing in or re-authenticating without the phone. A used code is removed | Same row |
| `two_factors` | `id`, `user_id`, `verified`, `failed_verification_count`, `locked_until` | Personal (account security state) | Whose 2FA it is, whether the first code was confirmed, and the lockout after 10 wrong codes | Same row |
| `invitations` | `email`, `role`, `invited_by`, `language` | Personal | Who was invited to which company, with which role, by whom, and the language of the email (T21). `invited_by` is emptied when the inviter is deleted (T28): the invitation still works, sent by "someone no longer at" the company | 30 days after it's used, revoked or expired: deleted when the company sends its next invitation |
| `invitations` | `token_hash` | Credential: the SHA-256 hash of the link's token. The token itself is never stored, logged or shown again (AUTH-6's rules) | Matching the link when it's opened. A resend or a new invitation to the same email replaces it | Same row |
| `invitations` | `id`, `company_id`, `expires_at`, `created_at`, `accepted_at`, `revoked_at` | Non-personal | Whether the link can still be used, and the members page's list | Same row |
| `password_reset_tokens` | `token_hash` | Credential: the SHA-256 hash of the link's token. The token itself is never stored, logged or shown again (AUTH-6) | Matching the link when it's opened | 30 minutes at most: deleted when it's used, when the person asks for a new link, or by the next request after it expires |
| `password_reset_tokens` | `user_id` | Personal (identifier) | Whose password the link changes (T22) | Same row |
| `password_reset_tokens` | `id`, `expires_at`, `created_at` | Non-personal | Whether the link can still be used | Same row |
| `login_throttles` | `key` | **Personal (pseudonymised)**: a keyed HMAC hash of the lowercased email that was typed, whether or not an account has it. The address itself isn't stored | Slowing down repeated failed sign-ins for one email (RATE-1) | 24 hours after the last failure |
| `login_throttles` | `failures`, `last_failure_at`, `blocked_until` | Personal (activity linked to the key) | How many sign-ins failed and when the next try is allowed | Same row |
| `verifications` | `identifier`, `value` | **Credential**: Better Auth's short-lived values. From T20 it holds the step between password and 2FA code: a random ID and the person's user ID, plus a count of wrong codes | Finishing a sign-in that needs a 2FA code | Deleted when the code is right or the step ends; Better Auth deletes expired rows (10 minutes) at the next 2FA step, at most once a minute |
| `verifications` | `id`, `expires_at`, `created_at`, `updated_at` | Non-personal | Housekeeping | Same row |
| `security_events` | `user_id`, `target_user_id` | Personal (identifiers) | Who acted, and whom the event was about, for investigating abuse and for "I didn't do that" (LOG-1, ISO 27001 8.15). Legal basis: legitimate interest in keeping the service and its companies secure | **90 days**, then deleted by the app (LOG-4). Database triggers refuse any edit, and any earlier delete. No foreign keys, so it outlives the account it names until then |
| `security_events` | `ip`, `user_agent` | Personal | Where a request came from. The IP is the server's own view of the client, never a header the client sent (T08). The user agent is cut at 200 characters | Same row |
| `security_events` | `details` | Personal (pseudonymised) | What the event says, as allowlisted keys only (LOG-2): a **masked** email such as `a***@example.com`, a role, a reason code, a count. Never a password, token, code, session ID or full email, and text is cut at 100 characters | Same row |
| `security_events` | `id`, `created_at`, `event`, `outcome`, `company_id`, `request_id`, `method`, `path` | Non-personal on their own (activity times once linked to a person) | What happened, when, in which company, and which request; the path has no query string (LOG-2) | Same row |
| `known_devices` | `user_id`, `token_hash` | Personal (pseudonymised): an Owner's ID and the SHA-256 hash of the random device cookie their browser holds. The cookie itself is never stored or logged, and it signs nobody in | Telling an Owner when they sign in on a device not seen before (LOG-3, T24). Legal basis: legitimate interest in the account's security | Unused for 400 days, then deleted (the cookie lasts 400 days too). At most 10 per Owner. All deleted when the person stops being an Owner, or their account goes |
| `known_devices` | `id`, `created_at`, `last_seen_at` | Personal (activity times) | When the device was first and last used to sign in | Same row |
| `owner_countries` | `user_id`, `country` | Personal: the countries an Owner has signed in from, as two-letter codes from DB-IP's data, looked up in memory (`data/README.md`). The IP isn't kept here | Telling an Owner when they sign in from a new country (LOG-3, T24). Legal basis: legitimate interest in the account's security | Same as `known_devices` |
| `owner_countries` | `id`, `created_at`, `last_seen_at` | Personal (activity times) | When the country was first and last seen | Same row |
| `notifications` | `user_id`, `actor_user_id` | Personal (identifiers) | Whom a notification is for, and who did what it's about, so the bell can show people what needs them (SPEC-notifications, T26). The actor's name is looked up when the list is shown, never copied. When the actor is deleted, `actor_user_id` becomes the nil UUID, which no account has: "A former member" (T28) | **90 days** after the last update, read or not, then deleted. At most 500 per person, the oldest read ones going first. A person's own go with their account |
| `notifications` | `type`, `subject_kind`, `subject_id`, `params` | Personal (activity linked to a person) | What it's about: a registered type, the item's kind and ID, and its params, which are IDs and enums only, never free text, at most 1 KB. Labels come from the item's own module when shown, with an access check | Same row |
| `notifications` | `id`, `company_id`, `count`, `created_at`, `updated_at`, `read_at` | Personal (activity times) | Which company, how many times it was grouped, when it arrived, was last grouped and was read | Same row |
| `company_profiles` | `tax_number`, `vat_number` | **Confidential**: the organisationsnummer or Steuernummer, and the VAT number. A sole trader's org. number is their personnummer, so it's treated as personal data. Encrypted with AES-256-GCM and `DATA_KEY`, bound to the company and the column (DB-3, SPEC-company §9.2). Shown to the company's Owners only, printed on its invoices, never logged | Printing the legally required seller details on quotes and invoices (SPEC-company §4) | As long as the company exists; deleted with it. The copies printed on quotes and invoices are kept as long as those (below) |
| `company_profiles` | `bankgiro`, `plusgiro`, `iban` | **Confidential**: the company's account numbers, encrypted like the ID numbers (DB-3). Changing them needs a fresh 2FA code and emails every Owner (§8, ADM-2) | Where customers pay, printed on invoices | Same row |
| `company_profiles` | `street`, `street2`, `postal_code`, `city`, `privacy_contact`, `seat`, `register_court`, `register_number`, `directors`, `supervisory_chair` | Business contact details; **personal** for a sole trader working from home, and the directors' names are personal. Printed on invoices by law, so not encrypted. Owners only on the settings page; members see them printed on documents, and the address and privacy contact in the staff privacy notice (SPEC-privacy §8.2), as does someone holding a working invitation link | The seller's address, register details and managing directors (§ 14 UStG, § 35a GmbHG, mervärdesskattelagen 17 kap.) | Same row |
| `company_profiles` | `logo_file`, `logo_type`, `logo_hash` | Business: the logo's random file name under `STORAGE_DIR/uploads/company/<company id>/`, its type and its SHA-256. The image is stored with its metadata removed (EXIF, GPS, text), INP-5 | Showing the logo on the company's documents and pages | The file is deleted when replaced or removed; backups keep it until they age out (DB-5) |
| `company_profiles` | `id`, `company_id`, `payment_terms_days`, `quote_numbering`, `invoice_numbering`, `small_business_exempt`, `f_skatt`, `aktiebolag`, `state`, `municipal_days`, `legal_form`, `bic`, `created_at`, `updated_at` | Non-personal | The company's settings: terms, number patterns, tax situation, whether it's an aktiebolag (its invoices then print its seat, ABL 28 kap. 5 §), federal state, the holidays only its town has (T36), legal form and the bank's BIC | Same row |
| `customers` | `name`, `contact_person`, `email`, `phone`, `street`, `street2`, `postal_code`, `city` | Personal: contact details of the company's customers, who are people, or people at companies (SPEC-customers §3, T32). The company decides what to keep; ERP System processes it for them. Never logged, nor is what someone searches for (LOG-2) | Knowing and reaching the company's customers. Legal basis: the company's, usually the contract with the customer or its legitimate interest (GDPR Art. 6(1)(b) and (f)) | Until the company deletes the customer through `privacy`, or deletes itself. Archiving keeps everything |
| `customers` | `vat_id` | **Confidential**: the customer's VAT ID. A Swedish sole trader's holds their personnummer. Encrypted with AES-256-GCM and `DATA_KEY`, bound to the company, the column and the row, so two customers' values can't be swapped (DB-3, SPEC-customers §8). Owners and Managers only: an Employee's answer has no such field. Never searched or logged | The buyer's VAT ID on invoices within the EU | Same row; cleared when the customer becomes a person or moves outside the EU |
| `customers` | `id`, `company_id`, `kind`, `country`, `archived_at`, `created_at`, `updated_at` | Personal once linked to the customer: which company they belong to, person or company, their country, and when they were added, archived and last changed | Listing and sorting, and noticing two people changing the same customer | Same row |
| `customer_tags` | `id`, `company_id`, `customer_id`, `tag`, `tag_key` | Personal: labels the company's staff put on a customer. `tag_key` is the tag in lower case, so "VIP" and "vip" are one | Grouping and finding customers | Deleted with the customer, or when the tag is taken off |
| `customer_notes` | `body` | Personal: what the company's staff wrote about a customer, in their own words (SPEC-customers §6, T33). The page asks them to leave out health and other private details, and says the customer can ask to read it. Never logged (LOG-2), and never in the export of the member who wrote it | Remembering what was agreed with a customer. Legal basis: the company's legitimate interest (GDPR Art. 6(1)(f)) | Until its author, an Owner or a Manager deletes the note, or the customer is deleted |
| `customer_notes` | `author_user_id` | Personal: which member of staff wrote the note, from their session. Never in the customer's export: it's about the employee | Showing colleagues whom to ask, and letting only the author change the note. Legal basis: the company's legitimate interest (GDPR Art. 6(1)(f)) | Emptied when the author's account is deleted: the note then shows "A former member" |
| `customer_notes` | `id`, `company_id`, `customer_id`, `created_at`, `edited_at` | Personal once linked to the customer or the author: which customer the note is on, when it was written and last changed | Showing the notes in order, and saying when one was changed | Same row |
| `staff_profiles` | `phone`, `position`, `start_date`, `leave_half_days`, `manager_user_id` | Personal: a member's work details (SPEC-staff §3, T34). Seen by the person, the company's Owners and the person's manager; a colleague's looks like one that doesn't exist (ADM-1). Only an Owner changes them, and the person their own phone number. The security log names the fields that changed, never their values (LOG-2). No health data | Reaching the employee, organising the work and knowing their yearly leave. Legal basis: the employment contract, and for the leave days the law on paid leave (GDPR Art. 6(1)(b) and (c)) | Until the person is deleted through `privacy`, or the company deletes itself. When the manager is deleted, `manager_user_id` is emptied: the profile then says "Needs a manager" |
| `staff_profiles` | `id`, `company_id`, `user_id`, `created_at`, `updated_at` | Personal once linked to the person: whose profile it is, and when it was first saved and last changed | Finding the profile, and noticing two people changing it at once | Same row |
| `leave_requests` | `type` | **Sensitive (health)**: whether a member's leave is vacation, special, unpaid or sick leave (SPEC-staff §4, §5, T35). That someone is off sick is health data, even without a reason (GDPR Art. 9), and the app never asks for one. Encrypted with AES-256-GCM and `DATA_KEY`, bound to the company, the column and the row (DB-3); every type is sealed as one letter, so the ciphertexts are as long as each other. Opened only for the person, their manager and the Owners. Never in a log, an address, an error or a notification (LOG-2) | Deciding on leave, planning the work, and giving the leave and sick pay the law gives. Legal basis: the employment contract and the laws on paid leave and sick pay (GDPR Art. 6(1)(b) and (c)). For sick leave also Art. 9(2)(b), with 3 kap. 2 § of Sweden's Data Protection Act (2018:218) and § 26 Abs. 3 BDSG | Two years after the end of the leave year it ended in, the same for every type; the daily job deletes it. Sooner when the person is deleted through `privacy`, or the company deletes itself |
| `leave_requests` | `comment`, `decision_note` | **Confidential**: what the person wrote with a request, and the note with a rejection. People write private things there, so both are encrypted like `type`, though the form asks them to leave health details out. Sick leave has no comment at all. The same people read them | Explaining a request, and why it was rejected | Same row |
| `leave_requests` | `first_day`, `first_part`, `last_day`, `last_part`, `status` | Personal: when a member is away, and whether that was approved. Not encrypted: checking for overlaps needs them. Leave that was recorded on its first day and never decided can hint at illness, which section 6 weighs. Colleagues don't see them | Counting the days, refusing two at once, and showing an approver who else is away | Same row |
| `leave_requests` | `decided_by`, `decided_at` | Personal: who last decided, cancelled or changed it, and when | Showing the person who did, and settling who changed what | Same row; `decided_by` is emptied when that person is deleted: it then says "A former member" |
| `leave_requests` | `id`, `company_id`, `user_id`, `delete_on`, `created_at`, `updated_at` | Personal once linked to the person: whose leave it is, when it was sent and last changed, and the day it's deleted | Finding it, and deleting it on time without opening anything encrypted | Same row |
| `leave_adjustments` | `year_start`, `half_days` | Personal: days an Owner added to a member's leave for one leave year, or took off it, such as saved ones (SPEC-staff §7, T36). Only an Owner sets them, and the number has no reason next to it. They're part of the balance, which only the person, their manager and the Owners see (ADM-1). The security log names the field, never the number (LOG-2) | Knowing how much leave someone has left. Legal basis: the employment contract and the law on paid leave (GDPR Art. 6(1)(b) and (c)) | Until the person is deleted through `privacy`, or the company deletes itself. Setting it to nothing deletes the row |
| `leave_adjustments` | `id`, `company_id`, `user_id`, `updated_at` | Personal once linked to the person: whose leave it changes, and when it was last set | Finding it | Same row |
| `projects` | `name`, `description` | Personal when the company's own text names someone, such as a customer (SPEC-tasks §3 and §10, T38). The form says who can read the description, and asks people to leave health and other private details out. Seen by Owners, Managers and the people on the project; it's a 404 for anyone else (ADM-1). Never logged and never in an address (LOG-2) | Knowing what the company is working on. Legal basis: the company's legitimate interest in organising its work (GDPR Art. 6(1)(f)) | Until the project is deleted, or the company deletes itself. Deleting a customer doesn't change the text: the deletion page lists their projects, so an Owner can clean them first |
| `projects` | `customer_id` | Personal once linked to the customer: whom the project is for. The customer's export has the project, without the names of staff | Finding whom the work is for. Same legal basis | Emptied when the customer is deleted. It stays when they're archived |
| `projects` | `created_by` | Personal: which member of staff created the project, from their session. Owners and Managers see it; Employees don't | Knowing whom to ask. Same legal basis | Emptied when the person is deleted: the page then says "A former member" |
| `projects` | `id`, `company_id`, `status`, `created_at`, `updated_at` | Non-personal: the project's status, and when it was created and last changed | Finding the project, and noticing two people changing it at once | Same row |
| `project_members` | `user_id`, `project_id` | Personal: who is on which project (T38). The people on a project see each other's names, and no email, phone number or role. Owners and Managers choose them (`projects:manage`) | Letting an Employee see the projects they work on, and nothing else. Legal basis: the company's legitimate interest in organising its work (GDPR Art. 6(1)(f)), as the staff notice says | Until they're taken off the project, or they, the project or the company are deleted |
| `project_members` | `id`, `company_id` | Non-personal | Finding the row | Same row |
| `tasks` | `title`, `description` | Personal when the company's own text names someone (SPEC-tasks §4 and §10, T39). The form says who can read them, and asks people to leave health and other private details out. Seen by Owners, Managers, the people on the task's project and whoever has the task; it's a 404 for anyone else (ADM-1). Never logged and never in an address (LOG-2) | Knowing what there is to do. Legal basis: the company's legitimate interest in organising its work (GDPR Art. 6(1)(f)) | Until the task is deleted, or the company deletes itself. Deleting a person or a customer doesn't change the text |
| `tasks` | `assignee_user_id`, `due_on`, `priority`, `status`, `done_at` | Personal once it's someone's: who has which task, by when, how far it is and when it was finished. The same people see it. The app makes no statistics about people from it (§16) | Sharing out the work, and seeing what's late. Same legal basis | `assignee_user_id` is emptied when that person is deleted, or taken off the project while the task is open. The rest goes with the task |
| `tasks` | `created_by`, `updated_by` | Personal: who created the task and who changed it last, from their sessions. Whoever sees the task sees both names | Knowing whom to ask. Same legal basis | Emptied when that person is deleted: the page then says "A former member" |
| `tasks` | `id`, `company_id`, `project_id`, `created_at`, `updated_at` | Non-personal: which project it belongs to, and when it was created and last changed | Finding the task, and noticing two people changing it at once | Same row |
| `task_comments` | `body` | Personal: what the company's staff wrote about a task, in their own words (SPEC-tasks §8 and §10, T41). The page says who can read it, and asks people to leave health and other private details out. Seen by whoever can open the task: Owners, Managers, the people on its project and whoever has it; it's a 404 for anyone else (ADM-1). Never logged (LOG-2), never in a notification, and never in the export of the member who wrote it. A customer's export has the comments on their projects' tasks, without the names of staff | Working out together how a task is done. Legal basis: the company's legitimate interest in organising its work (GDPR Art. 6(1)(f)) | Until its author, an Owner or a Manager deletes it, or the task or the project is deleted, or the company deletes itself. Deleting a person or a customer doesn't change the text |
| `task_comments` | `author_user_id` | Personal: which member of staff wrote it, from their session. Never in the customer's export: it's about the employee | Showing colleagues whom to answer, and letting only the author change it. Same legal basis | Emptied when the author's account is deleted: the comment then shows "A former member" |
| `task_comments` | `id`, `company_id`, `task_id`, `created_at`, `edited_at` | Personal once linked to the author: which task the comment is on, and when it was written and last changed. Those two times are in the author's own export | Showing the comments in order, and saying when one was changed | Same row |
| `quotes` | `customer_id`, `buyer_name`, `buyer_address` | Personal: whom the quote is for, and once it's sent, the name and address it prints (SPEC-sales §3 and §13, T42). Not encrypted, like the same details in `customers`, because the list searches the name. Owners and Managers only (ADM-1). The list is searched by POST, so a name is never in an address or an access log (LOG-2) | Offering a customer something at a price. Legal basis: steps before a contract, at the customer's request (GDPR Art. 6(1)(b)); for an accepted quote, the law on business records (Art. 6(1)(c)) | A draft until someone deletes it. Sent: until `keep_until`, which is two years after "valid until", or for an accepted quote the end of the 8th year after it was accepted in Sweden and the 6th in Germany (SPEC-sales §11). The daily job deletes it the day after. Deleting the customer deletes the quotes they didn't accept, and empties `customer_id` on the ones they did (Art. 17(3)(b)) |
| `quotes` | `seller` | **Confidential**: a sent quote's copy of the company's name, address, org. or tax number, VAT number and, for a GmbH or UG, its register details and directors. A Swedish sole trader's org. number is their personnummer. Encrypted with AES-256-GCM and `DATA_KEY`, bound to the company, the column and the row (DB-3), so a copy moved to another quote doesn't open. No bank details: a quote doesn't print them | Showing the quote as it was sent, after the company's page has changed. Legal basis: as above | Same row |
| `quotes` | `reference`, `text`, `notes` | Personal: what the company wrote for the customer, in its own words, and the notes the law asks for. Never logged (LOG-2) | Printed on the quote. Same legal basis | Same row |
| `quotes` | `created_by`, `sent_by` | Personal: which Owner or Manager created and sent the quote, from their sessions. Not printed, and not in the customer's export: it's about the employee | Colleagues knowing whom to ask. Legal basis: legitimate interest (GDPR Art. 6(1)(f)) | Emptied when that person is deleted. The quote stays |
| `quotes` | `id`, `company_id`, `status`, `dated_on`, `valid_until`, `language`, `number`, `small_business_exempt`, `vat_per_rate`, `net`, `vat`, `total`, `answered_on`, `keep_until`, `created_at`, `updated_at` | Personal once linked to a customer who is a person: the quote's number, status, dates and amounts. Not encrypted: the reports will add the amounts up (T54). Never logged | Finding the quote and showing what it says; `keep_until` says when it's deleted | Same row |
| `quote_lines` | `description`, `exempt_reason` | Personal once linked to a customer: what they were offered, in the company's own words, and why a line has no VAT | Printed on the quote. Same legal basis as the quote | Deleted with its quote |
| `quote_lines` | `id`, `company_id`, `quote_id`, `position`, `quantity`, `unit`, `unit_price`, `vat_rate`, `basis_points`, `net` | As above: the line's place, quantity, price and VAT rate | Working out the totals on the server (INP-4) | Same row |
| `invoices` | `customer_id`, `buyer_name`, `buyer_address` | Personal: whom the invoice is for, and once it's issued, the name and address it prints (SPEC-sales §5 and §13, T43). Not encrypted, like the same details in `customers` and `quotes`, because the list searches the name. The buyer's VAT number is never printed or copied. Owners and Managers only (ADM-1); searched by POST, never logged (LOG-2) | Charging for what was sold. Legal basis: the contract with the customer (GDPR Art. 6(1)(b)), and once it's issued, the law on invoices and business records (Art. 6(1)(c): mervärdesskattelagen 17 kap. and bokföringslagen 7 kap.; §§ 14 and 14b UStG and § 147 AO) | A draft until someone deletes it, or its customer. Issued: until `keep_until`, the end of the 8th year after the year of issue in both countries (SPEC-sales §11), then deleted by the daily job. Deleting the customer only empties `customer_id` (Art. 17(3)(b)). Database triggers refuse any other change (migration 0022) |
| `invoices` | `seller` | **Confidential**: an issued invoice's copy of what `quotes.seller` holds, and the bank accounts it prints. Encrypted and bound in the same way (DB-3), so a copy moved to another invoice doesn't open | Showing the invoice as it was issued, after the company's page has changed: an account can't be swapped on an invoice that's already out. Legal basis: as above | Same row |
| `invoices` | `reference`, `text`, `notes` | Personal: what the company wrote for the customer, in its own words, and the notes the law asks for. Never logged (LOG-2) | Printed on the invoice. Same legal basis | Same row |
| `invoices` | `created_by`, `issued_by`, `confirmed` | Personal: which Owner or Manager created and issued the invoice, from their sessions, and what they said yes to when they did (VAT for a buyer abroad, or a PDF where the law asks for an e-invoice). Not printed, and not in the customer's export: it's about the employee. The security log's `invoice_issued` says who and when, with no amount and no name (LOG-1, LOG-2) | Colleagues knowing whom to ask, and the company knowing who decided. Legal basis: legitimate interest (GDPR Art. 6(1)(f)) | The two links are emptied when that person is deleted. The invoice stays |
| `invoices` | `id`, `company_id`, `quote_id`, `dated_on`, `supply_from`, `supply_to`, `payment_terms_days`, `due_on`, `language`, `number`, `small_business_exempt`, `vat_per_rate`, `net`, `vat`, `total`, `keep_until`, `created_at`, `updated_at` | Personal once linked to a customer who is a person: the invoice's number, dates and amounts. Not encrypted: the reports will add the amounts up (T54). Never logged | Finding the invoice and showing what it says and when it's due; `keep_until` says when it's deleted | Same row |
| `invoice_lines` | `description`, `exempt_reason` | Personal once linked to a customer: what they bought, in the company's own words, and why a line has no VAT | Printed on the invoice. Same legal basis as the invoice | Deleted with its invoice, and never on its own once it's issued |
| `invoice_lines` | `id`, `company_id`, `invoice_id`, `position`, `quantity`, `unit`, `unit_price`, `vat_rate`, `basis_points`, `net` | As above: the line's place, quantity, price and VAT rate | Working out the totals on the server (INP-4) | Same row |
| `document_counters` | `id`, `company_id`, `kind`, `year`, `last` | Non-personal: the last number given in each series, such as quotes in 2027 (SPEC-sales §7, T42) | Numbers without gaps, and never the same one twice. Also what says that a company has sent something, which locks its country and its number format | As long as the company exists, even after its quotes and invoices are gone |
| `job_runs` | `id`, `name`, `started_at`, `finished_at`, `outcome`, `steps` | Non-personal: when the daily job ran, how it ended, and each step's name, row or file count and error code (SPEC-privacy §11, T30) | Knowing that backups and retention ran, and noticing a missed night | Kept with the database; nothing in it is tied to a person |
| `retired_workspaces` | `slug_skeleton`, `free_from` | Non-personal: a deleted company's workspace address, as its look-alike skeleton, and the day it can be taken again. Nothing about the company or a person is kept with it (SPEC-privacy §7, T28) | Refusing the address at sign-up for 90 days, so nobody receives the old company's bookmarks and links | 90 days, then free; the daily job (T30) deletes the row |

**Where invoices are kept.** The database, its backups and the files are on Hostinger's servers in an EU country, which may be another than the company's own (SPEC-privacy §9). Both countries allow that for a company's books: Sweden when the company has told Skatteverket ([BFL 7 kap. 3 a §](https://data.riksdagen.se/dokument/sfs-1999-1078.html)), and Germany within the EU (§ 146 Abs. 2a AO). Telling Skatteverket is up to each company, so the company page says it next to the invoice numbers (T43).

Only the company's Owners see its events, on the security log page, and only the operator sees events before sign-in, which have no company (T24). That includes the operator's own alerts (`alert_sent` with no company).

Managers' and Employees' devices and countries are never recorded.

The country data in `data/` (DB-IP, CC BY 4.0) lists IP ranges, not people. The breached-password list in `data/` isn't personal data about our users: it's a public list of common passwords, used only to refuse them (AUTH-3, `data/README.md`).

---

## 2. Tables without `company_id`

Every business table has `company_id`. These are the only exceptions:

| Table | Why |
|---|---|
| `rate_limit_counters` | Limits apply before anyone has logged in or is known to belong to a company |
| `__drizzle_migrations` | The migration history belongs to the database, not to a company |
| `companies` | It **is** the tenant: every other company-owned row points to it (TEN-1) |
| `users`, `accounts` | An account belongs to one company (T23a), through its membership. What it can reach comes from `memberships`, which has `company_id`. The email stays unique across ERP System, so the account itself isn't kept in a company's rows. |
| `signup_requests` | No company exists yet: it's created when the link is followed |
| `login_throttles` | It counts failed sign-ins per email before anyone is known to belong to a company, whether or not the email has an account |
| `verifications` | Better Auth's own table for a sign-in in progress, before the session (and so the company) exists |
| `two_factors` | A person's authenticator app belongs to their account, like their password (SPEC-identity §2) |
| `password_reset_tokens` | A password belongs to the account, so a reset is for the account and ends all its sessions (SPEC-identity §9, T22) |
| `known_devices`, `owner_countries` | Where a person signs in from belongs to their account, like their 2FA. Only Owners have rows, and they're deleted when the person stops being an Owner (T24) |
| `retired_workspaces` | The company it belonged to has been deleted (T28) |
| `job_runs` | The daily job runs for the whole service, not for one company (T30) |

---

## 3. Database lockdown (DB-1, DB-2)

| Control | Local development | Hostinger (production) |
|---|---|---|
| No remote connections | MariaDB listens on `127.0.0.1` only (T01) | The remote connection list is **empty** (checked 2026-11-28). No database exists yet. |
| The app can only read and write data | `erp_app`: SELECT, INSERT, UPDATE, DELETE only. Tested: DROP, TRUNCATE, CREATE, ALTER, CREATE INDEX, GRANT, CREATE USER, CREATE and DROP TRIGGER and other databases are all refused. | **Open.** Hostinger creates one user per database, and the API has no way to restrict its rights. Proposed as an exception, with the owner's approval, when the production database is created. |
| Schema changes only through migrations | `erp_migrate` has schema rights and is used only by `pnpm db:migrate` and the test setup. The app never gets its credentials. It also has TRIGGER, for the security log's lock (T24). | Depends on the decision above. |
| The security log can't be edited (LOG-4) | Triggers refuse every update of `security_events`, and every delete of an event younger than 90 days. `erp_app` can't drop them or empty the table. Tested. | The triggers apply to Hostinger's one user too, but it could drop them. Creating them there is checked when the production database is created (T24). |
| Strong credentials | 40-character random passwords from `pnpm setup:local`, only in the gitignored `.env`. The app refuses passwords under 32 characters. | Set by the owner in hPanel (SEC-1). |
| One statement per query | `multipleStatements: false`, tested | Same code |
| Parameterized queries (INP-3) | ESLint blocks `sql.raw()` and SQL built with `${}` or `+`. A test proves the rule fires, and another stores injection payloads as plain text. | Same code |

---

## 4. Backups (DB-4, T30)

| | Database | Uploaded files |
|---|---|---|
| What they hold | Every table, so every kind of data in section 1, except sessions, sign-ins and sign-ups in progress, reset links, failed sign-in counters and rate-limit counters | The companies' logos |
| Where | `STORAGE_DIR/backups/db`, outside the web folder | `STORAGE_DIR/backups/files/<date>`, outside the web folder |
| Encryption | AES-256-GCM with `BACKUP_KEY`, which is in neither the database nor the backups. ID numbers, bank details and 2FA keys inside are also still encrypted with their own keys | None: they are the same files as in `uploads` (hard links) |
| Kept | 30 days, then the daily job deletes them | 30 days, then the daily job deletes them |

- **Deleted data** stays in the backups until they are 30 days old (DB-5). Restoring an older one means repeating the deletions made since (SPEC-privacy §9).
- **Hostinger's own backups** are the second copy, on Hostinger's side.

---

## 5. Where the other controls are

The mapping of every rule to ISO 27001, SOC 2 and GDPR is in [security_Rules.md](security_Rules.md#compliance-mapping), and test results are in its Report. This file grows as modules add personal data: users (identity), customers, employee profiles (staff) and so on.

---

## 6. Impact assessment: leave and sick leave (GDPR Art. 35, T35)

**Why there is one:** Sweden's authority requires an assessment when [two of its nine criteria](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/konsekvensbedomning/nar-ska-en-konsekvensbedomning-genomforas/) are met. This meets two: sensitive data, about people who depend on the one who holds it, their employer.

**Whose it is:** each company decides over its own staff's data, and ERP System handles it for them. A company that used the app for real would need an assessment of its own, and could start from this one. The app holds only made-up people today.

**Made** on 2026-12-22 with T35. The owner approved storing sick leave (GEN-2) with SPEC-staff the same day. **Look at it again** when colleagues start to see absences in the calendar (T47), or before anything new about an absence is stored.

### What happens to the data

An employee asks for leave or reports sick. Their manager, or an Owner, decides on a request; sick leave is recorded at once. The app keeps the type, the days, a comment, the note with a rejection, and who last changed it. It's deleted two years after the leave year it ended in.

### Is it needed, and is it no more than needed?

- **Needed:** an employer has to know who is away, how much paid leave is used, and from when to pay sick pay.
- **Left out:** the reason, a diagnosis and a doctor's certificate. Neither country's law needs the employee to say what's wrong (SPEC-staff §5.1). There's no field for it, and the form for other leave asks people to leave health details out.
- **As few people as possible:** the person, their manager and the Owners.
- **Informed:** the staff notice has a section on it, in the country's language and English.
- **Their rights:** an Owner exports or deletes a person's data in the app (SPEC-privacy §5 and §6).

### The risks, and what's done about them

| Risk to the person | What's done | What's left |
|---|---|---|
| A colleague learns that someone is or was ill | Out of reach looks like it doesn't exist (ADM-1). The one function that tells others about absences doesn't read the type, and merges sick leave during a vacation into one absence. The bell says the same for every type | Low. Someone away without notice may still be noticed at work |
| A manager who no longer manages them keeps seeing it | The role and the manager are read again on every request, and on every change | Low |
| Another company sees it | The company scope on every query (TEN-1), tested for every route | Low |
| The database or a backup is stolen | The type, the comment and the note are encrypted, tied to their row, with a key that is in neither. Backups are encrypted again (DB-4) | **Accepted:** the days are readable. Leave recorded on its first day and never decided hints at illness. Encrypting the days would stop the overlap check and the calendar |
| It turns up in a log, an email or a browser's history | The type and the texts are only ever in a request's body. Refusals name a field and a code. There are no emails about leave. Tested | Low |
| Someone writes a diagnosis in a comment | Sick leave has no comment. The form asks people to leave health details out, and what they write is encrypted | Low, and theirs to delete by asking an Owner |
| It's kept too long, or used against them later | The same two years for every type, deleted by the daily job. No totals or reports on sick leave | Low |

**Conclusion:** the risk that's left isn't high, so the authority doesn't have to be consulted first (Art. 36).
