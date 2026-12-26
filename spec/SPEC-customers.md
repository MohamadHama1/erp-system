# Spec: customers — V1

- **Module:** `customers` (app.md §4). Tasks T32 and T33 in `tasks/todo.md`.
- **Status:** approved by the owner on 2026-12-22 ("Approve both"), with the recommendations for the three open questions. This is the GEN-2 approval for the item in §9: customers' contact details, notes and VAT IDs are a new kind of personal data.
- **Builds on:** SPEC-identity (the permission matrix, the scoped data layer), SPEC-jurisdiction (postal codes, VAT IDs), SPEC-company (field encryption) and SPEC-privacy (export and deletion).

## 1. Objective

One list of everyone the company sells to, with what's needed to reach them, quote them and invoice them, and the notes staff share about them.

**What success looks like:** someone answering the phone types three letters, opens the right customer, reads the last note and adds a new one, in under ten seconds.

**User stories:**
- **An Owner or Manager:** "I add a customer once, tag them, and pick them later for quotes, projects and appointments."
- **An Employee:** "I look up a customer's phone number and write down what we agreed, but I can't change their details."
- **An Owner:** "A customer asks what we hold about them, or wants to be deleted. I do either in a minute."

## 2. Decisions this spec builds on

- **app.md §5, customers:** search, tag filter and sorting; a person or a company with contact details, address and VAT ID; notes with author and time; free-text tags; archived instead of deleted, with real deletion through `privacy`.
- **The permission matrix:** everyone reads customers and adds notes (`customers:read`, `customers:note`). Owners and Managers add, edit and archive them (`customers:manage`). All three permissions are already in the code.
- **app.md §12:** the API answers within 300 ms (p95) with 10,000 customers.
- **DB-3 and SPEC-company §9.2:** ID numbers are encrypted in the app. A Swedish sole trader's VAT ID contains their personnummer, so every customer's VAT ID is treated as an ID number.
- **app.md §13:** the leads pipeline and CSV import and export of customers are deferred.

## 3. What a customer is

| Field | Rules | Required |
|---|---|---|
| Kind | A **person** or a **company** | yes |
| Name | 1–100 characters | yes |
| Contact person | 1–100 characters. Companies only | no |
| Email | A valid address, up to 254 characters | no |
| Phone | 5–30 characters: digits, spaces and `+ ( ) - /`. Kept as it was typed | no |
| Street, second line | 1–100 characters each | no |
| Postal code | Checked by `jurisdiction` for an address in Sweden or Germany. Elsewhere, 1–12 characters | no |
| City | 1–60 characters | no |
| Country | An ISO country code. Starts as the company's own country. Names come from the browser's own `Intl.DisplayNames`, in all four languages | yes (has a default) |
| VAT ID | Companies only, in any EU country's format (§5). Encrypted | no |
| Tags | Up to 20, each 1–30 characters (§4) | no |

- **Only the name is needed to save a customer.** What an invoice needs is checked when one is issued (T43), and the page says what's missing then.
- **Nothing else is asked for (DB-5):** no birthday, no personnummer or Steuer-ID, no free "extra fields".
- **Switching a company to a person** clears the contact person and the VAT ID. The form says so before saving.
- **Two people editing at once:** a save sends the `updatedAt` it started from. If someone else saved in between, the answer is 409 `CHANGED_MEANWHILE`, and the page offers the current version instead of silently overwriting it.

## 4. The list

- **Search** looks in the name, contact person, email, phone and city. It ignores upper and lower case and accents, so "muller" finds "Müller". The VAT ID can't be searched, because it's encrypted.
- **Search text stays out of web addresses.** It's often a person's name, and web servers' access logs usually keep full URLs. So a search is a `POST` with the text in its body, and the address bar shows only the tag, kind, status, sorting and page. The text stays in the browser's own history, so going back finds the same search again (T32).
- **Filters:** one tag, the kind, and **Archived** (off by default).
- **Sorting:** by name (default), city or date added, in either direction. Names sort by the reader's language: å, ä and ö come last in Swedish, and ä sorts with a in German.
- **Pages** of 50, with the total ("1,243 customers").
- **Tags** are free text. Typing one suggests the company's existing tags with how often each is used. "VIP" and "vip" count as the same tag, and the first spelling wins. A tag nobody uses any more disappears by itself.

## 5. VAT IDs from the whole EU (T32)

- **Why:** a company in Malmö sells to one in Copenhagen. `jurisdiction` checks only Swedish and German numbers today.
- **What's added:** `validateEuVatNumber`, using the [European Commission's format table (VIES, Question 11)](https://ec.europa.eu/taxation_customs/vies/#/faq): 27 member states plus Northern Ireland (`XI`), with Greece as `EL`. Swedish and German numbers keep their own, stricter checks.
- **The format only.** Passing means a number is well formed, not that it exists. Asking VIES would send customers' numbers to an outside service (GEN-2), so that isn't in V1. The page links to VIES for anyone who wants to check by hand.
- **Outside the EU** the field is hidden.
- **V1 still doesn't invoice across borders without VAT.** Reverse charge stays out (SPEC-jurisdiction §13).

## 6. Notes (T33)

- **A note** is 1–2,000 characters of plain text, with its author and time. Newest first, 20 at a time.
- **The author can change or delete their own note.** A changed note shows "edited" and when.
- **Owners and Managers can delete anyone's note, but not rewrite it.** A note can hold something wrong or private about a customer, so somebody has to be able to remove it (GDPR Art. 16 and 17). Nobody can put words under another person's name.
- **A hint under the field:** "Customers can ask to read this. Leave out health and other private details."
- **Links in notes aren't clickable,** so a note can't be used to send colleagues to a fake page.
- **When the author's account is deleted,** the note stays and shows "A former member".
- **An archived customer's notes can only be read (T33).** Adding, changing and deleting all wait until the customer is restored, for everyone: "read-only" means the same on the whole page.
- **Too long is said, never cut off (T33).** The field takes a pasted text of any length and says how long it is, instead of quietly dropping its end.
- **A half-written note isn't lost by accident (T33).** Leaving the page asks first, as the form does (§10).

## 7. Archive, export and deletion

- **Archive** hides a customer from the list and from every "choose a customer" field. Their page still opens, read-only, with **Restore**. Work already linked to them stays.
- **Export (T32):** SPEC-privacy §5 gains its third scope, one customer: the details with the VAT ID decrypted, the tags, and the notes with their times. **Authors' names are left out,** because they're the employees' personal data, not the customer's.
- **Deletion (T32):** the same flow as for a member (SPEC-privacy §6): what will happen is listed, export is offered first, then the Owner types the customer's name and a fresh 2FA code. The customer, their tags and their notes are deleted.
- **Invoices won't stand in the way.** An issued invoice keeps its own copy of the buyer's name and address for as long as the law says (T43), so the customer's record can always go. `tasks`, `sales` and `calendar` each say in their own spec what they do when a customer is deleted.
- **A member's export** lists the notes they wrote by time only, not the text: that's about someone else.
- **The staff privacy notice gains a section (T33):** the notes someone writes carry their name and time, so the notice says so (SPEC-privacy §8.2).

## 8. Data

**`customers`** (T32)

| Column | Notes |
|---|---|
| `id`, `company_id` | A random UUID (TEN-1), and the company |
| `kind`, `name`, `contact_person`, `email`, `phone` | §3 |
| `street`, `street2`, `postal_code`, `city`, `country` | §3 |
| `vat_id` | Encrypted with `DATA_KEY` (DB-3) |
| `archived_at` | Empty while active |
| `created_at`, `updated_at` | |

**`customer_tags`** (T32): `id`, `company_id`, `customer_id`, `tag`, `tag_key`. One row per customer and tag, unique per customer. `tag_key` is the tag without its capitals, compared byte by byte: it makes "VIP" and "vip" one tag, and keeps "får" and "far" apart, which the search's collation wouldn't.

- **Saving writes only the tags that differ,** each row by its own ID (T32). Deleting "all their tags" when there are none locks an empty stretch of the index, and two saves at the same moment, even in two companies, then deadlock. A test sends 30 at once.

**`customer_notes`** (T33): `id`, `company_id`, `customer_id`, `author_user_id` (emptied when the author is deleted), `body`, `created_at`, `edited_at`.

- **Encryption is tied to the row.** Today a sealed value is bound to its company and column. A table with many rows also needs the row's ID in there, or someone with write access to the database could swap two customers' VAT IDs unnoticed. T32 added the row as an optional part of `FieldContext`; values already stored didn't change.
- **Kept** until the company deletes the customer. Archived customers aren't deleted automatically in V1.
- **COMPLIANCE.md** gains a row for every column (DB-6).

## 9. Routes

| Route | Who | Does |
|---|---|---|
| `POST /api/c/:ws/customers/search` | `customers:read` | One page of the list, with the total (§4) |
| `GET /api/c/:ws/customers/tags` | `customers:read` | The company's tags with their counts |
| `GET /api/c/:ws/customers/:id` | `customers:read` | One customer. **An Employee's answer leaves out the VAT ID,** which they don't need and which can be a personnummer |
| `POST /api/c/:ws/customers` | `customers:manage` | Adds one |
| `PUT /api/c/:ws/customers/:id` | `customers:manage` | Saves the details and tags |
| `POST /api/c/:ws/customers/:id/status` | `customers:manage` | Archives or restores |
| `GET /api/c/:ws/customers/:id/notes?before=<cursor>` | `customers:read` | 20 notes |
| `POST /api/c/:ws/customers/:id/notes` | `customers:note` | Adds a note |
| `PUT /api/c/:ws/customers/:id/notes/:noteId` | `customers:note`, the author | Changes it |
| `DELETE /api/c/:ws/customers/:id/notes/:noteId` | The author, or `customers:manage` | Deletes it |
| `POST /api/c/:ws/privacy/export` | `privacy:export`, fresh 2FA code | Gains `scope: 'customer'` |
| `GET /api/c/:ws/privacy/customers/:id/erasure` and `POST …/erase` | `privacy:delete`; erasing needs a fresh 2FA code | §7 |

- Another company's customer is 404, the same as one that doesn't exist. Changing an archived customer, or adding, changing or deleting a note on one, is 409 `CUSTOMER_ARCHIVED`.
- **No new rate limits.** The general limits apply (RATE-1).

**GEN-2 item (approved 2026-12-22):** storing customers' contact details, notes and VAT IDs, which are a new kind of personal data.

## 10. Pages

- **`/customers`:** a table on wide screens (name, contact, city, tags) and one card per customer on phones. Loading, empty ("Add your first customer"), no matches ("Clear the search") and error states each have their own text.
- **`/customers/:id`:** the details with links to call and email, the tags, then the notes with the writing field on top. T55 puts two tabs under the details: **Notes**, which opens first, and **History** (SPEC-insights §6).
- **`/customers/new` and `/customers/:id/edit`:** one form. Errors sit next to their fields, and leaving with unsaved changes asks first.
- **Someone without `customers:manage`** sees no add, edit or archive buttons. The server refuses regardless.
- **Leaving with unsaved changes (T32):** `UnsavedChanges` asks inside the app, and the browser asks when the tab is closed. Any later form can use it. It needs React Router's data router, so `main.tsx` now starts one; the routes themselves didn't change.
- **The notes (T33)** are one section, `CustomerNotes.tsx`. Changing a note opens the field in its place, and deleting one asks under it. If someone archives the customer meanwhile, what was typed stays in the field and the page says what to do.
- **Deleting a customer** has its own page, `/customers/:id/delete`, which shares its flow with a member's (`privacy/ErasureFlow.tsx`).
- **All four languages.** Names, addresses and notes set their own text direction, so a Swedish address reads correctly on an Arabic page. The design follows DESIGN.md.

## 11. Threat model (GEN-1)

**What's worth stealing or breaking:** the customer list itself (contact details of up to thousands of people), sole traders' personnummer inside VAT IDs, and what staff wrote about people.

| STRIDE | Abuse | Defence | Test |
|---|---|---|---|
| Spoofing | Adding, changing or archiving a customer from another site | The CSRF token on every change (SES-3) | A request without it is 403 |
| Tampering | An Employee edits a customer through the API | `customers:manage` on the server (ADM-1) | 403 for each changing route |
| Tampering | Rewriting a colleague's note | Only the author can change a note | 403 for a colleague, a Manager and an Owner |
| Tampering | Swapping two customers' encrypted VAT IDs in the database | The row's ID is part of the encryption (§8) | A swapped value fails to decrypt |
| Tampering | SQL in the search, or `%` and `_` to match everything | Parameterised queries, wildcards escaped, sorting from a fixed list (INP-3) | `%` finds only names containing it; an unknown sort is 422 |
| Repudiation | "I never wrote that" | Author and time come from the session, never the request | A body naming an author is 422 |
| Information disclosure | Another company's customers, tags or notes | The scoped data layer (TEN-1); 404 | The tenancy sweep over every new table and route |
| Information disclosure | A note's ID used under another customer | The route checks that the note belongs to that customer | 404 |
| Information disclosure | Names in access logs and error reports | Search text goes in the body; logs keep paths only (LOG-2) | The log scan after a search finds no name |
| Information disclosure | An Employee reads a sole trader's personnummer | The VAT ID isn't in their answer | An Employee's response has no `vatId` field |
| Information disclosure | Script or a `javascript:` link in a name, note or email | React escapes text; notes have no links; the email is validated before `mailto:` (INP-2) | The script-text browser test covers every field |
| Denial of service | Huge notes, thousands of tags, slow searches | Lengths and counts capped; pages of 50; the general limit | Each cap is 422. The list stays under 300 ms (p95) with 10,000 customers |
| Elevation of privilege | Adding notes to an archived customer to get around "read-only" | The status is checked in the same transaction | 409 |

**Added when the notes were designed (T33):**

| STRIDE | Abuse | Defence | Test |
|---|---|---|---|
| Tampering | An Employee deletes a colleague's note, such as a complaint about them | Only the author, an Owner or a Manager can (`customers:manage`) | 403, and the note is still there |
| Tampering | Changing or deleting a note on an archived customer | The same check as for adding, under a lock on the customer | 409 for all three |
| Repudiation | Trying colleagues' notes one by one through the API, unnoticed | Each refusal is an `access_denied` event with who tried (LOG-1) | The event is in the security log, without the note's text |
| Spoofing | A note that looks like someone else's: control characters, or a name typed in its text | Control characters are refused, and the author is shown beside the text, never in it | 422 for a control character; the browser test reads the author apart from the text |
| Information disclosure | A customer's export names the employees who wrote about them | The export's columns are listed by name, without the author | No name or ID of the author in the file |
| Information disclosure | A member's export holds what they wrote about customers | Times only (§7) | The text isn't in the file |
| Information disclosure | A deleted colleague is still named by their notes | `author_user_id` is emptied in the deletion's own transaction | The raw row has no author, and the page says "A former member" |
| Information disclosure | The text of a note in the logs | Bodies are never logged (LOG-2) | The log scan after adding, changing and a refused one finds none of it |
| Denial of service | Thousands of notes on one customer | 20 at a time, from an index in the page's own order | The first page stays under 300 ms (p95) |
| Denial of service | Adding a note while the customer is being deleted | The deletion locks the company and then the customer, a note the other way round, so the database may stop one of them. A stopped note runs again from the start (`retryOnClash`) and finds the customer gone | A deletion that always clashes (`tests/setup/clash.ts`): the note's answer is 404, never an error. Saving a customer has the same test |

## 12. Tests

- **Unit:** every EU VAT format with a valid and an invalid example; the field schemas; escaping of search wildcards; the encryption's row binding, and that old values still open.
- **API with a real database:** the matrix for every route and role; the tenancy sweep; search, filters, each sorting (with å, ä, ö and ü) and paging; tags in different spellings; the conflict answer; archived customers; notes and who may change them; a customer's export and deletion against the real rows; the raw row holds ciphertext.
- **Speed:** 10,000 generated customers, and the list, a search and a tag filter each within 300 ms (p95). The same for a customer with 5,000 notes: the newest 20, and 20 from the middle (T33).
- **Browser:** add, find, tag, edit, archive and restore a customer; write, change and delete a note; the Employee's view; export and delete a customer. In English and Arabic at 1440 and 375 px, with axe-core.
- **Data:** the seed gains fictional customers in both demo companies.

## 13. Project structure

```
src/shared/customers/            the field, search and note schemas, the country list
src/shared/cursor.ts             the "older ones" cursor, shared with notifications and the security log
src/shared/jurisdiction/         + validateEuVatNumber, with its source
src/server/db/schema/customers.ts
src/server/modules/customers/    routes.ts, store.ts, notes-routes.ts, notes.ts, personal-data.ts
src/server/security/             field-crypto.ts gains the optional row
src/client/modules/customers/    the list, one customer, the form, the notes
```

## 14. Boundaries

- **Always:** go through the company scope; check the role on the server; keep names and search text out of URLs and logs.
- **Ask first:** any new field about a person; an outside check of VAT IDs; import or export of the list; showing Employees more.
- **Never:** ask for a personnummer; put a customer's data in a notification; delete a customer outside `privacy`.

## 15. Not in V1

- The leads pipeline, and CSV import and export (app.md §13).
- Several contact people or addresses per customer.
- Spotting duplicates and merging them.
- Renaming a tag everywhere at once.
- Checking VAT IDs against VIES.
- A reminder to delete customers archived for a long time.
- Files attached to customers or notes.

## 16. Open questions

All three were decided on 2026-12-22, with the recommendations.

1. **Changing and deleting notes** (§6). Recommended: **authors change and delete their own; Owners and Managers can delete anyone's.** The alternative is notes that never change, which makes it hard to remove something a customer has the right to have removed.
2. **VAT IDs from every EU country** (§5). Recommended: **yes, checking the format only.** The alternative is only Swedish and German numbers, so a Danish customer's number couldn't be saved.
3. **Employees and VAT IDs** (§9). Recommended: **hide them from Employees,** since a Swedish sole trader's contains their personnummer.

## 17. Changes to app.md (made on approval, 2026-12-22)

- **§5, customers:** VAT IDs are accepted from all EU countries; an Employee doesn't see them; who can change and delete notes.
- **§13, deferred:** the items in §15 that aren't there yet.

## 18. Acceptance criteria (app.md §5, customers)

- [x] List with search, tag filter and sorting. Customers can be a person or a company, with contact details, address and VAT ID. (T32)
- [x] Notes record their author and time (T33). Tags are free text (T32).
- [x] Customers are archived instead of deleted. Real deletion goes through `privacy`. (T32)
- [x] The Owner can export and delete one customer (app.md §5, privacy). (T32)
- [x] The list, a search and a tag filter answer within 300 ms (p95) with 10,000 customers. (T32) Measured on the development computer on 2026-12-22, with as many in another company: 21 to 45 ms, and the tags 92 ms (`speed.db.test.ts`).
