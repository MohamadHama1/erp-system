# Spec: company — V1

- **Module:** `company` (app.md §4). Task T27 in `tasks/todo.md`.
- **Status:** approved by the owner on 2026-12-20 ("Approve them"), with the recommendations for Open questions 1 and 2. This is the GEN-2 approval for §9.4: storing ID numbers and bank details, which are a new kind of sensitive data, the app's first file upload (the logo), and `DATA_KEY`.
- **Built:** 2026-12-21 (T27). The details are on quotes and invoices since T43, and in their PDFs since T44.
- **Builds on:** SPEC-identity (the `companies` table, workspaces, the Owner role, re-authentication), SPEC-jurisdiction (validators, invoice rules, holidays) and SPEC-platform (storage, CSP, errors).

## 1. Objective

The Owner enters the company's details once: its name, logo, address and payment terms, its country's tax IDs and bank details, and how quotes and invoices are numbered. Every quote and invoice then prints them. The company's country decides which fields are asked for and how each one is checked.

**What success looks like:** a new Owner fills in one settings page, and can then issue an invoice their country's law accepts (T43) without being asked for anything else.

**User stories:**
- **An Owner in Sweden:** "I enter my org. number, VAT number, F-skatt and Bankgiro once, and every invoice shows them."
- **An Owner in Germany:** "I pick my federal state, so the calendar and leave use my state's holidays. As a GmbH, my register details print on every invoice."
- **An Owner anywhere:** "I see what's still missing before I can invoice, and nobody but me can change where customers send their money."

## 2. Decisions this spec builds on

- **app.md §2, assumption 3:** the country is SE or DE, chosen at sign-up. It could change until the first invoice was issued; on approval, until the first quote or invoice is created (§7, Open question 1).
- **app.md §5, company:** the basics (name, logo, address, payment terms of 14 days unless changed), the Swedish and German fields, the number formats, validation by `jurisdiction`, and the details on every quote and invoice.
- **The permission matrix:** company settings are the Owner's alone (`company:manage`).
- **SPEC-jurisdiction §7:** the fields a full invoice needs. Two of them come from this module: F-skatt in Sweden, and a GmbH's register details in Germany (§ 35a GmbHG).
- **INP-5:** the upload rules. **T05:** files live under `STORAGE_DIR` (`$HOME/erp-storage` on Hostinger), outside each deploy's folder.
- **The owner's decision on 2026-12-20:** each company shows its staff a privacy notice (SPEC-privacy §8.2). It names the company and how to reach it, so the profile gains an optional **privacy contact** email.
- **CLAUDE.md:** anything specific to Sweden or Germany lives in `jurisdiction`. T27 adds three things there: postal code checks, a Plusgiro check, and the default number formats (§5).

## 3. The profile

### 3.1 Every company

| Field | Rules | Required to invoice |
|---|---|---|
| Company name | 1–100 characters. Already in `companies.name`; this page edits it | yes |
| Logo | PNG or JPEG (§6) | no |
| Street address | 1–100 characters, plus an optional second line | yes |
| Postal code | SE: 5 digits, shown as `123 45`. DE: 5 digits. Checked by `jurisdiction` | yes |
| City | 1–60 characters | yes |
| Default payment terms | Whole days, 0–120. 14 unless changed; 0 means due on receipt | yes (has a default) |
| Privacy contact | An optional email address, shown in the staff privacy notice. If it's empty, the notice gives the postal address only | no |

The address is always in the company's country. Invoices print the country's name, in the invoice's language, below the city.

### 3.2 Sweden

| Field | Rules | Required to invoice |
|---|---|---|
| Organisationsnummer | `validateOrganisationsnummer` | yes |
| Aktiebolag (T43) | Yes or no. An aktiebolag prints its seat on quotes and invoices (ABL 28 kap. 5 §) | yes, without a default |
| Seat (säte, T43) | 1–60 characters. Only for an aktiebolag | for an aktiebolag |
| Momsbefrielse | On or off. Off by default | yes (has a default) |
| Momsregistreringsnummer | `validateSwedishVatNumber`, and it must be this org. number's (`SE` + the 10 digits + `01`) | yes, unless momsbefrielse is on. Hidden while it's on, since it must not be printed then |
| F-skatt | Yes or no. When yes, invoices print "Godkänd för F-skatt" (`jurisdiction`'s note) | yes (has a default: no) |
| Bankgiro | `validateBankgiro` | at least one of Bankgiro, Plusgiro and IBAN |
| Plusgiro | `validatePlusgiro`, which T27 adds to `jurisdiction` with its source | |
| IBAN | `validateIban` | |
| BIC | `validateBic`. Asked for only with an IBAN | no |

### 3.3 Germany

| Field | Rules | Required to invoice |
|---|---|---|
| Federal state | One of the 16 (`GermanState`). It sets the public holidays (`holidays(year, { state })`) | yes |
| Town-only holidays (T36) | Checkboxes for the days only some of the state's towns have, in Bayern, Sachsen and Thüringen. All off at first. Another state's are never kept, and moving the company to another country clears them (SPEC-staff §7) | no |
| Kleinunternehmer | On or off. Off by default | yes (has a default) |
| Steuernummer | `validateSteuernummer` | at least one of the two (§ 14 Abs. 4 Nr. 2 UStG). A Kleinunternehmer needs one too |
| USt-IdNr. | `validateUstIdNr` | |
| IBAN | `validateIban` | yes |
| BIC | `validateBic` | no (SEPA needs only the IBAN) |
| Legal form | Einzelunternehmen, GbR, GmbH, UG (haftungsbeschränkt), or another form | yes |
| Registered office (Sitz) | 1–60 characters. Only for a GmbH or UG | for a GmbH or UG |
| Register court and number | For example "Amtsgericht Hamburg" and "HRB 123456". Only for a GmbH or UG | for a GmbH or UG |
| Managing directors | 1–10 full names. Only for a GmbH or UG | for a GmbH or UG |
| Chair of the supervisory board | One full name, optional. Only for a GmbH or UG that has one | when it has one |

A UG is a GmbH in law (§ 5a GmbHG), so both set `jurisdiction`'s `gmbh` situation. Other forms with their own rules for business letters, such as an AG or a GmbH & Co. KG, aren't covered in V1 (§13).

### 3.4 Ready to invoice

The settings page lists every required field that's still empty, by name, with a link to it. `sales` (T43) asks the same function before it issues an invoice, so the page and the refusal always agree: `missingForInvoicing(profile)`, built from `jurisdiction`'s `fieldsFor(situation)` plus this module's own required fields. A quote needs less, so it has its own function beside it: `missingForQuotes` (T42). It asks for the name, the address and what the company's legal form has to print on every letter: in Germany the legal form with a GmbH's register details, and in Sweden the answer to "Aktiebolag" and, for one, its org. number and seat (T43).

**Where the invoices are kept** (T43): a hint next to the number formats says that the server is in an EU country that may not be the company's own. Swedish law allows that once the company has told Skatteverket, and German law allows it within the EU (SPEC-sales §11).

## 4. How quotes and invoices use the profile

- **`sales` reads the profile** through this module's own store, which decrypts it, inside the same transaction that sends a quote (T42). `printedSeller` in `src/shared/sales/printed.ts` picks the few details a document prints, so nothing else gets into its copy. An invoice's has the bank accounts besides (`printedPayee`, T43).
- **Issued documents keep a copy.** When `sales` issues a quote or an invoice, it copies the details it prints into the document. A later change to the profile never changes an issued document (GoBD, Bokföringslagen). `sales`' spec (T37) classifies its copies.
- **Drafts follow the profile.** A draft shows the profile as it is now.

## 5. Numbering

- **Patterns:** one for quotes and one for invoices. The defaults come from `jurisdiction`:

  | | Quotes | Invoices |
  |---|---|---|
  | SE | `O-{YYYY}-{0001}` | `F-{YYYY}-{0001}` |
  | DE | `AN-{YYYY}-{0001}` | `RE-{YYYY}-{0001}` |

- **Tokens:** `{YYYY}` is the year the document is issued. `{0001}` is the counter, as wide as its digits (3 to 6). Everything else is literal: letters, digits, `-`, `/`, `_` and `.`, at most 30 characters. A pattern has exactly one counter.
- **The counter** starts at 1 and has no gaps (`sales` assigns it, T42). With `{YYYY}` in the pattern it restarts each year; without it, it never restarts.
- **Changing a pattern:** allowed until the first document of its kind is issued, then locked. Both laws allow more than one series, but V1 keeps one per kind, so nothing can collide.
- **The page** shows the next number the pattern makes, for example `F-2027-0001`.

## 6. The logo (the first upload, INP-5)

- **Types:** PNG and JPEG only, checked by their bytes, never the name or the declared type. That's narrower than INP-5's list: PDF libraries can't embed WebP, and a logo is never a PDF.
- **Size:** at most 1 MB, and between 16 and 4,096 pixels on each side, read from the file's header before anything else. That keeps a crafted image from expanding into gigabytes later.
- **How it's sent:** the file itself is the request body, with `Content-Type: image/png` or `image/jpeg`. No multipart parser is needed, so no new dependency. The route's body limit is 1 MB; the app's 1 MB default stays for every other route.
- **Checked whole:** PNG chunks with their lengths and CRCs, ending in `IEND`; JPEG segments with their lengths, up to the image data. A truncated or malformed file is refused. So is one with more than 1,000 chunks or segments, or a JPEG with more than 100 scans: real ones have far fewer, and a 5 MB file with 1.3 million empty ones kept the server busy for half a second (security pass 3).
- **Metadata removed:** only what drawing needs is kept.
  - **PNG:** `IHDR`, `PLTE`, `IDAT`, `IEND`, `tRNS`, `gAMA`, `cHRM`, `sRGB` and `iCCP`. Text, EXIF, time and animation chunks are dropped.
  - **JPEG:** the frame, Huffman and quantisation tables, `APP0` (JFIF), `APP2` (colour profile) and `APP14` (Adobe colour). EXIF, XMP, IPTC and comments are dropped.
- **Stored:** `STORAGE_DIR/uploads/company/<company id>/<random>.png|jpg`. The person's file name is never used. Replacing or removing the logo deletes the old file (backups keep it until they age out, DB-5).
- **Served:** `GET /api/c/:ws/company/logo`, to any signed-in member of the company, with the stored type, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline` (an approved image type, INP-5), `Cache-Control: private, no-cache` and an ETag.
- **On quotes and invoices (T44):** the PDF has the logo the company had when it was made (SPEC-sales §9). A PNG prints in every form the check above lets through. A JPEG has to be in greys or RGB, with 8 bits: one in CMYK colours is kept and shown as before, but isn't printed. `logoPrints` in the profile's answer says which it is, and the page then asks for a PNG or an RGB JPEG.

## 7. Changing the country

- **Allowed while the company has no quote, no invoice and no expense, drafts included.** A draft's prices, VAT rates and currency belong to its country, so a draft locks it too, and so does an expense (added 2026-12-25, SPEC-finance §10, built in T50). This replaced app.md's "until the first invoice is issued" (Open question 1).
- **It needs a fresh 2FA code** (the 5-minute re-authentication, ADM-2): everything about the company's rules changes with it.
- **What it changes:** the currency, time zone, VAT rates, holidays and invoice rules all follow. The other country's tax and bank fields are cleared, and the number patterns go back to the new country's defaults. In the same transaction, recorded leave gets the day the new country's leave year says it's deleted on (SPEC-staff §10). `company` doesn't know about leave: `app.ts` hands it what other modules keep by the country's rules.
- **Once locked,** the page shows the country with the reason it can't change.

## 8. Protecting the bank details

Changing where customers send money is the classic invoice fraud. So:
- **A fresh 2FA code** is needed to save bank details (Bankgiro, Plusgiro, IBAN, BIC), even for an Owner who's signed in.
- **Every Owner is emailed** when they change, with which fields changed (never the values) and who changed them. The email says what to do if it wasn't them.
- **The security log** records it as `company.bank_details_changed`.

## 9. Data and protection

### 9.1 The table

`company_profiles`: one row per company, keyed by `company_id`, created the first time the page is saved. The name stays in `companies`. Countries' fields share the table; the other country's columns stay empty.

### 9.2 Encryption (DB-3, a GEN-2 item)

These are sensitive in COMPLIANCE.md's terms, so they're encrypted in the app before saving:
- **ID numbers:** organisationsnummer and momsregistreringsnummer (a sole trader's org. number is their personnummer), Steuernummer and USt-IdNr. (a sole trader's tax number is personal).
- **Bank accounts:** Bankgiro, Plusgiro and IBAN.

How:
- **AES-256-GCM**, one random IV per value. The company's ID and the column's name are the additional authenticated data, so a value can't be copied to another company or field and still decrypt.
- **A key of its own:** `DATA_KEY`, a new environment variable (32 random bytes, base64), rather than one derived from `COOKIE_SECRET`. Rotating the cookie secret after a leak then doesn't lose the company data. Each value starts with its key's version (`v1:`), so the key can be rotated later.
- **Not encrypted:** BIC (it names a bank), the register details (public in the Handelsregister), the managing directors' names (legally printed on every business letter), the address and the switches. They're classified in COMPLIANCE.md all the same.

### 9.3 What's logged (LOG-1, LOG-2)

`company.updated` (the names of the fields that changed), `company.bank_details_changed`, `company.country_changed`, `company.logo_changed` and `company.logo_rejected` (with the reason: type, size, dimensions or structure). Never a value: no ID number, IBAN or address.

### 9.4 GEN-2 items for approval

1. **New sensitive data:** company ID numbers and bank account numbers (encrypted, §9.2), and managing directors' names.
2. **The first upload route:** within INP-5, and narrower (PNG and JPEG, 1 MB), with its own rate limit (§11).
3. **A new environment variable:** `DATA_KEY`, required in production (SEC-2). You set it in hPanel before the deploy that brings T27.

## 10. Routes and the page

| Route | Access | What it does |
|---|---|---|
| `GET /api/c/:ws/company` | `company:manage` | The profile, decrypted, with the missing fields and the country's lock state |
| `PUT /api/c/:ws/company` | `company:manage` | Saves everything except bank details, the country and the logo. Field errors come back as 422 (INP-1) |
| `PUT /api/c/:ws/company/bank` | `company:manage`, fresh 2FA code | Saves bank details (§8) |
| `PUT /api/c/:ws/company/country` | `company:manage`, fresh 2FA code | Changes the country while allowed (§7) |
| `PUT /api/c/:ws/company/logo` | `company:manage` | Replaces the logo (§6) |
| `DELETE /api/c/:ws/company/logo` | `company:manage` | Removes it |
| `GET /api/c/:ws/company/logo` | any signed-in member | The image (§6) |

**The page:** `/c/<ws>/settings/company`, in the account menu beside Members and Security log, for Owners only. It has five parts:
1. **Company:** name, logo, address, payment terms and privacy contact.
2. **Taxes:** the country's IDs and switches.
3. **Bank details:** saving asks for a code.
4. **Numbers:** the two patterns, with the next number each makes.
5. **Country:** shown, with the change action or the reason it's locked.

**Settings** itself, `/c/<ws>/settings`, is the page the menu opens. It lists the three pages for Owners, company details, members and the security log, each with a line on what it's for. (Added at Checkpoint H: until then it said it would come in a later step.)

**Ready to invoice** sits at the top until nothing's missing. Every language keeps the local terms (Organisationsnummer, F-skatt, Steuernummer, USt-IdNr.), with a plain explanation beside each in the page's language. The page works from 360 px, in all four languages, with Arabic mirrored.

## 11. Rate limits (RATE-1)

| Route | Limit |
|---|---|
| Logo uploads | 20 per hour per company |
| Bank details and country changes | Re-authentication's own limit (10 per 15 minutes per session) applies to the code |

Everything else falls under the general 100 per minute per IP.

## 12. Threat model (GEN-1)

**Where untrusted data enters:** the profile form, the logo's bytes and the country change.

**What's worth stealing or breaking:** the bank details (redirecting customers' payments), the ID numbers (a sole trader's personnummer), and the invoices' legal correctness.

| STRIDE | Abuse | Defence | Test |
|---|---|---|---|
| Spoofing | A member of company B reads or edits A's profile or logo | The scoped data layer; B's session is refused on A's workspace (TEN-1) | The tenancy sweep covers every route here |
| Tampering | A stolen Owner session swaps the IBAN | A fresh 2FA code, an email to every Owner, the security log (§8) | Saving without a fresh code gets 403; the email goes out, without the values |
| Tampering | Changing the country after invoicing, to dodge its rules | The server refuses once a quote or invoice exists (§7) | A refused change with a draft and with an issued invoice |
| Tampering | Moving one company's encrypted IBAN into another's row | The company ID and column are the GCM's additional data | Decryption fails for a copied value |
| Repudiation | "I didn't change the bank details" | The security log, with who, when and from where | The event is written |
| Information disclosure | ID numbers in logs, errors or the database | Encrypted at rest; never logged (LOG-2) | The raw row holds ciphertext (DB-3); the log scan finds no test IBAN |
| Information disclosure | A photo's GPS position in the logo | Metadata removed (§6) | An uploaded JPEG with EXIF GPS comes back without it |
| Information disclosure | A Manager or Employee reads the bank details | `company:manage` only | 403 for both, logged |
| Denial of service | A huge file, or a small one that decodes huge | The 1 MB body limit, the header's dimensions checked first, the rate limit | A 2 MB body, a 10,000 px PNG and the 21st upload in an hour are refused |
| Elevation of privilege | A polyglot or SVG logo that runs script | PNG and JPEG only by their bytes; `nosniff`; never SVG | An SVG, HTML renamed to `.png`, and a PNG with a script appended are refused |
| Elevation of privilege | Script in the name or address | Plain text everywhere (INP-2); PDFs write text, not HTML | The INP-2 strings show as plain text |

## 13. Not in V1

- Business-letter details for other legal forms, such as an AG (§ 80 AktG) or a GmbH & Co. KG (§ 125a HGB).
- Contact details on invoices (phone, email, website): the law doesn't ask for them.
- More than one number series per kind of document.
- Showing the logo in the app's header.

## 14. Tests

- **Unit:**
  - each country's schema, with every `jurisdiction` validator's failure mapped to a field error
  - `missingForInvoicing` for each situation: momsbefrielse, F-skatt, Kleinunternehmer, a GmbH, a UG
  - the number patterns: tokens, widths, characters, the next number
  - the image checks: PNG and JPEG structure, every dropped chunk and segment, the dimensions
  - the field encryption: a round trip, a wrong company, a wrong column, a tampered value
- **API, with the real database:**
  - every route with every role
  - the tenancy sweep
  - 422 for each bad field
  - bank details and country changes without a fresh code
  - the country lock with a draft and with an issued invoice (with a fake `sales` check until T43 exists)
  - the logo's whole path: upload, serve with the right headers, replace (the old file is gone), remove
  - the raw row's ciphertext (DB-3)
  - the security log events, and the log scan for values
- **Browser (Playwright):** an Owner in Sweden and one in Germany fill in the page from empty until **Ready to invoice** is gone, in English and Arabic, at 1440 and 375 px. Bank details ask for a code. A Manager doesn't see the page.

## 15. Project structure

```
src/shared/company/            the schemas and missingForInvoicing (shared by server and browser)
src/shared/jurisdiction/       + postal codes, Plusgiro and number format defaults, with their tests
src/server/modules/company/    routes, profile store, logo checks and files, the bank email
src/server/security/field-crypto.ts   field encryption (DB-3), beside the other security code, for later modules too
src/server/db/schema/company.ts
src/client/modules/company/    SettingsPage, CompanySettingsPage and its parts
```

## 16. Boundaries

- **Always:** validate every ID and bank field with `jurisdiction`; encrypt the fields in §9.2; ask for a fresh code for bank details and the country; email the Owners about bank changes.
- **Ask first:** any other file type, a bigger logo, a new legal form with its own rules, or showing the details anywhere outside quotes, invoices and this page.
- **Never:** log or export an ID number or IBAN outside the Owner's own export (SPEC-privacy §5); trust the declared file type; keep the person's file name; let a profile change alter an issued document.

## 17. Open questions

Both were decided on 2026-12-20, with the recommendations.

1. **The country lock:** it locks at the first quote or invoice, drafts included (§7). app.md's wording changed to match.
2. **German legal forms:** V1 asks for register details only for a GmbH or UG, as `jurisdiction` covers § 35a GmbHG. Other forms are §13.

## 18. Acceptance criteria (app.md §5, company)

- [x] **Basics:** the Owner edits company name, logo, address and default payment terms (14 days unless changed).
- [x] **Sweden:** org. number, VAT number, F-skatt yes/no (printed on invoices as "Godkänd för F-skatt"), Bankgiro or Plusgiro, IBAN, and momsbefrielse on or off.
- [x] **Germany:** Steuernummer and/or USt-IdNr., IBAN and BIC, Kleinunternehmer on or off, and federal state. A GmbH or UG adds its register details.
- [x] **Number formats:** invoice and quote numbers default by country (SE `F-{YYYY}-{0001}` / `O-…`, DE `RE-{YYYY}-{0001}` / `AN-…`).
- [x] **Validation:** every ID and bank field is checked by `jurisdiction`.
- [x] These details appear on every quote and invoice, on the page and in the PDF. (T43, T44)
- [x] ID numbers and bank details are encrypted at rest, and bank details change only with a fresh 2FA code and an email to every Owner.
