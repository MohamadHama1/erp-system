# Spec: sales — V1

- **Module:** `sales` (app.md §4). Tasks T42 to T45 in `tasks/todo.md`.
- **Status:** approved by the owner on 2026-12-23 ("Approve both"), with the recommendations for the five open questions. This is the approval for the items in §15: the new sensitive data (GEN-2), the packages, the fonts and the PDF checker.
- **Builds on:** SPEC-jurisdiction (VAT, money, required fields, retention), SPEC-company (the company's details and number formats), SPEC-customers (the buyer), SPEC-notifications, SPEC-privacy and SPEC-identity (roles, the fresh 2FA code).
- **Built:** quotes (T42), invoices (T43) and their PDFs (T44) on 2026-12-24, and payments and cancellations (T45) on 2026-12-25.
- **Laws and libraries** were read on 2026-12-23. This spec is for a portfolio project, not legal advice.

## 1. Objective

A small business sends a quote, turns it into an invoice its country's law accepts, and sees who has paid.

**What success looks like:** a Manager turns an accepted quote into an invoice in under a minute. The app says exactly what's missing, if anything. The PDF has every field the law asks for, and nobody can change it afterwards.

**User stories:**
- **A Manager:** "I write a quote, send the PDF, and make it an invoice when the customer says yes. I mark it paid when the money arrives."
- **An Owner:** "I see what's open and what's late. If an invoice was wrong, I cancel it properly."
- **The company's accountant:** "Numbers have no gaps, issued invoices never change, and I can have them all as files."

## 2. Decisions this spec builds on

- **app.md §5, sales:** quotes, conversion, gapless numbers assigned at issue, the required-field check, the small-business exemption, totals from the server, PDFs in English, Swedish or German, payment status, locking, and cancellation by the Owner.
- **The permission matrix:** `sales:read` and `sales:write` for Owners and Managers, `invoices:cancel` for Owners. Employees see nothing of this module.
- **SPEC-company §4 and §5:** an issued document keeps its own copy of the company's details. The number formats lock at the first issued document.
- **SPEC-customers §7:** an invoice keeps its own copy of the buyer's name and address, so a customer can always be deleted.
- **SPEC-jurisdiction §4 and §7:** how totals are rounded, and which fields each law requires.
- **app.md §6:** PDFKit or pdfmake, chosen here. It mustn't block e-invoicing later.

**One correction to SPEC-jurisdiction.** It says the VAT rate follows the invoice date. The law goes by the day of supply:
- **Germany:** a change of rate applies to supplies made from the day it starts ([§ 27 Abs. 1 UStG](https://www.gesetze-im-internet.de/ustg_1980/__27.html)).
- **Sweden:** food delivered before 1 April 2026 has 12%, even if it's invoiced later ([verksamt.se](https://verksamt.se/en/news/temporarily-reduced-vat-food)).
- **So invoices take their rates by the last day of supply** (§5). The code already takes any date, so only its comments and that spec change (T43).

## 3. Quotes (T42)

| Field | Rules | Needed to send |
|---|---|---|
| Customer | One that isn't archived | yes, with a name |
| Lines | §4 | at least one |
| Valid until | A date from today on. 30 days ahead unless changed | yes |
| Customer's reference | Up to 100 characters, such as "Project Villa 12" | no |
| Text | Up to 2,000 characters of plain text, printed under the lines | no |
| PDF language | English, Swedish or German. The country's language unless changed | yes |

**Statuses**

| Status | Means | Next |
|---|---|---|
| Draft | Can be changed and deleted. It has no number | Sent |
| Sent | It has a number and a PDF, and is locked | Accepted, Rejected |
| Expired | Sent, and the valid-until date has passed. Worked out when shown, never stored | Accepted (after a hint that it has expired), Rejected |
| Accepted | The customer said yes | An invoice |
| Rejected | The customer said no | |

- **"Mark as sent"** gives it a number, copies the details it prints (§8) and makes the PDF. People send the PDF themselves (Open question 2).
- **Sending needs** the company's name and address, and the details its legal form must print on letters (§5). The page lists what's missing, as for an invoice.
- **Its VAT rates** are those of the day it's sent. If a rate changes before the work is done, the invoice takes the new one, and its review says so.
- **Accepted and Rejected** can be undone, until there's an invoice from the quote.
- **"Copy to a new draft"** is how a sent quote gets corrected.
- **"Create invoice"** on an accepted quote makes an invoice draft with the same customer, lines, reference, text and language. A quote has one invoice at a time: deleting the draft or cancelling the invoice frees it again.

**As built in T42 (2026-12-24):**
- **A draft stores no totals.** They're worked out each time it's shown, with that day's rates and exemption. Sending stores them, and is refused when the total isn't the one the person saw.
- **Two people at once:** a change says which version it started from, and an answer says which status it saw. If someone else was faster, nothing is overwritten and the page says so (`CHANGED_MEANWHILE`).
- **The quote is shown as it's printed,** in its own language and always left to right. The PDF will use the same words.
- **No bank account is printed on a quote,** because there's nothing to pay yet. The sealed copy doesn't hold one either.
- **An accepted quote whose customer was deleted** can't be undone (`CUSTOMER_DELETED`): it's only still there because it was accepted (§12).
- **The words for the company's numbers** ("Org.nr", "USt-IdNr.", "Registergericht") come from `jurisdiction`, in all three document languages.

## 4. Lines and totals

| Field | Rules |
|---|---|
| Description | 1–500 characters |
| Quantity | More than 0, at most 99,999.999, with up to 3 decimals |
| Unit | Piece, hour, day, week, month, km, m, m², kg, litre or flat rate. A fixed list, so the PDF can translate it |
| Net unit price | Up to 9,999,999.99, in the company's currency. Negative for a discount |
| VAT rate | One of the country's rates. Hidden with the small-business exemption |

- **Up to 100 lines,** in an order people can change by button. The net amount per VAT rate can't be negative, the total must be more than zero, and it's at most 999,999,999.99.
- **The server works out every total** with `calculateTotals` and never reads one from the browser (INP-4). The form shows a preview made by the same code.
- **How INP-4 applies here:** its rules on prices and paid orders are written for shops. Here an Owner or Manager types the price, because they're the seller. Quantities are stored as whole thousandths and money as whole öre or cents. There's no online payment in V1, so "paid" is set by hand (§6).
- **A line at the exempt rate** needs a reason, 1–200 characters, such as the paragraph that exempts it. Both laws ask for it on the invoice.

**Worked examples** (calculated with the code from T13; they become tests)

| | Lines, net | VAT | Total |
|---|---|---|---|
| **Sweden** | 7.5 h × 850.00 = 6,375.00 (25%) · 1 × 1,249.00 (25%) · 3 lunches × 145.50 = 436.50 (12%) → **8,060.50** | 25% of 7,624.00 = 1,906.00 · 12% of 436.50 = 52.38 → **1,958.38** | **SEK 10,018.88** |
| **Germany** | 7.5 h × 85.00 = 637.50 (19%) · 1 × 124.90 (19%) · 3 books × 14.55 = 43.65 (7%) → **806.05** | 19% of 762.40 = 144.86 · 7% of 43.65 = 3.06 → **147.92** | **€953.97** |
| **Either, with the exemption** | 7.5 h × 85.00 = **637.50** | none shown, with the legal note | **637.50** |

## 5. Invoices (T43)

An invoice draft has the fields of a quote, except "valid until". It has these besides:

| Field | Rules | Needed to issue |
|---|---|---|
| Delivered or done | One day, or a period from–to. The last day can't be after today | yes |
| Payment terms | The company's (SPEC-company §3.1), 0–120 days | yes |

**Issuing** is one step the person confirms on a review page. In one transaction, with the company's row locked, the server:
1. checks that the draft is the version the person saw (otherwise 409)
2. checks everything the country requires (below)
3. takes the rates by the last day of supply, and works out the totals again
4. takes the next number (§7)
5. sets the issue date to today at the company, and the due date from the payment terms
6. copies everything it prints into the invoice (§8), and locks it

- **There's no backdating.** The issue date is always the day it's issued.
- **If a total changed** since the review, for example because a rate did, nothing is issued and the review shows the new one.
- **If a VAT rate changed within the period,** the review asks for one invoice per rate period.

**What's required, and where it comes from.** `jurisdiction`'s `fieldsFor(situation)` decides; this is what fills each field:

| Field | Sweden: [ML 17 kap. 24 §](https://data.riksdagen.se/dokument/sfs-2023-200.html) | Germany: [§ 14 Abs. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html) | Filled by |
|---|---|---|---|
| Issue date | 1 | Nr. 3 | the server |
| Unique number | 2 | Nr. 4 | the server (§7) |
| Seller's VAT or tax number | 3, unless exempt | Nr. 2, always: the USt-IdNr., or else the Steuernummer | the company page |
| Seller's full name and address | 5 | Nr. 1 | the company page |
| Buyer's full name and address | 6 | Nr. 1 | the customer: name, street, postal code, city, country |
| Quantity and kind | 7 | Nr. 5 | the lines |
| Supply date | 8, when it differs | Nr. 6, always ([the month is enough](https://www.gesetze-im-internet.de/ustdv_1980/__31.html)) | the draft. Printed in both countries |
| Net per rate, unit price, discounts | 9 | Nr. 7 | the server |
| VAT rate and amount | 10, 11 | Nr. 8 | the server |
| Why there's no VAT | 13 | Nr. 8, and [§ 34a UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__34a.html) for a Kleinunternehmer | `jurisdiction`'s note, or the line's reason (§4) |
| F-skatt | [SFL 10 kap. 12 §](https://data.riksdagen.se/dokument/sfs-2011-1244.html), when approved | — | the company page |
| Company details | An aktiebolag: name, seat and org. number ([ABL 28 kap. 5 §](https://data.riksdagen.se/dokument/sfs-2005-551.html)) | A GmbH or UG: legal form, seat, register, directors ([§ 35a GmbHG](https://www.gesetze-im-internet.de/gmbhg/__35a.html)) | the company page |

- **Anything missing blocks issuing,** and the review lists each field with a link to the page that fixes it. Someone who can't open that page is told to ask an Owner.
- **The buyer's VAT number** is required only for reverse charge and sales within the EU, which V1 doesn't make. It isn't printed or copied (DB-5).
- **A gap found while writing:** a Swedish aktiebolag must print its seat, on quotes too, and the company page asks only German companies for one. T43 adds **"Aktiebolag"** (yes or no) and **"Seat"** to the Swedish page, and the rule to `jurisdiction`. The first has no default, so nobody issues an invoice without having answered it.

**Customers in another country.** V1 has no reverse charge or export rules (app.md §13), and VAT is often due where the buyer is: usually for services to businesses ([§ 3a Abs. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__3a.html), ML 6 kap. 33 §). In Germany, VAT that's shown by mistake is still owed ([§ 14c UStG](https://www.gesetze-im-internet.de/ustg_1980/__14c.html)). So the review explains this, and the person confirms that their own country's VAT is right. The confirmation is stored with the invoice (Open question 3).

**The small-business exemption**
- No VAT rate, amount or number is shown, and the country's note is printed.
- The app warns, but doesn't block, when this year's invoices pass the limit (SPEC-jurisdiction §4). The warning says that the company's other income counts too.

**As built in T43 (2026-12-24):**
- **Nothing goes out that the person didn't see.** The review hands out a fingerprint (SHA-256) of all the invoice would print: the company's details and bank accounts, the buyer's name and address, the lines, the notes and the totals. Issuing compares it, together with the draft's version and the confirmation. If anything changed meanwhile, nothing is issued, and the review shows it as it is now (409 `CHANGED_MEANWHILE`). It replaces the comparison of the total alone, which wouldn't have noticed a new bank account. Only the day isn't compared: an invoice always gets the date it's issued on, so a page left open past midnight issues with the new one.
- **The review page is the confirmation.** It shows who pays how much, by when and to which account, and there's no second question after it.
- **What's missing leads to one of three pages:** the invoice, the customer or the company.
- **A copy and an invoice from a quote start without the days of supply,** because those are what changes from one delivery to the next. Choosing the first day also sets the last one, until that's changed by hand.
- **A draft may hold any rate the country ever had.** Whether it was in force on the last day of supply is one of the things checked before it's issued.
- **VAT that's shown by mistake is owed in the whole EU** (Art. 203 of the VAT Directive), not only in Germany, so the text about buyers in another country says it for both. An exempt company reads another text, because its exemption doesn't cover sales in the buyer's country.
- **"Create invoice" needs an accepted quote.** Another one answers 409 `CHANGED_MEANWHILE`. A quote that has an invoice keeps its answer (`ALREADY_INVOICED`).

## 6. Payment and cancellation (T45)

**What an invoice shows,** worked out from its dates and never stored:

| Shown | When |
|---|---|
| Draft | Not issued |
| Open | Issued, not paid, due today or later |
| Overdue | Not paid, and the due date has passed at the company |
| Paid | It has a payment date |
| Cancelled | It has a cancellation invoice |

- **"Mark as paid"** asks for the date the money arrived: from the first day of supply to today. It can be undone, and both are in the security log. Paid means in full: there are no part payments in V1.
- **Overdue:** the nightly job tells Owners and Managers once per invoice, the first night after the due date.

**Cancelling (Owner only, with a fresh 2FA code, ADM-2)**
- It creates a **cancellation invoice** (*kreditfaktura*, *Stornorechnung*) with its own number from the same series, today's date, and every amount negated. It has the original's rates, supply date and details.
- It names the original's number and date. Swedish law asks for "en särskild och otvetydig hänvisning" (ML 17 kap. 22 §), and German law for a reference that's "spezifisch und eindeutig" ([§ 31 Abs. 5 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__31.html)).
- **It's never called "Gutschrift"** in German: in VAT law, that's an invoice written by the buyer (§ 14 Abs. 2 UStG).
- **Both stay,** each linked to the other. A cancellation covers the whole invoice and can't be cancelled itself. "Copy to a new draft" starts the corrected one.
- **If it was already paid,** the payment date stays, and the cancellation shows **To repay** until someone enters the date it was repaid (Open question 4). `finance` counts the payment in its month, and the repayment in its own.

**As built in T45 (2026-12-25):**
- **A cancellation has two statuses of its own:** "To repay", and "Cancellation" once there's nothing (left) to repay. The list filters by all seven.
- **It keeps the number and date of the invoice it cancels,** as well as the link. The original can be deleted a year earlier (§11), and the cancellation still says what it cancels.
- **It asks nobody to pay:** it has no due date, no payment terms and no bank accounts, and its copy of the company's details leaves the accounts out too (DB-5). Quantities stay as they were, and the prices are below zero. The original's free text isn't repeated.
- **A day of payment** can be corrected or undone until the invoice is cancelled. After that, only the repayment can change: from the day the customer paid to today.
- **`paid_by` is whoever entered the day.** On a cancellation, that's the day of the repayment. Undoing it empties both.
- **"Copy to a new draft" from a cancelled invoice keeps the days of supply,** because the corrected one is for the same delivery. Any other copy starts without them. A cancellation can't be copied: its prices are below zero.
- **The quote is free at once:** it can be answered differently, or become an invoice again.
- **A cancelled invoice doesn't count towards the small-business limit** (§5).
- **Told once means once.** An invoice that was paid, undone and is late again isn't told a second time. Each country's own day decides when it's late.
- **The database's lock covers it** (migration 0024): what a cancellation prints of the original can't change, and the link can only be emptied. Payment days can change, because they aren't printed.

## 7. Numbering

- **A counter per company, kind (quotes, invoices) and year,** in the format from SPEC-company §5. The year is the issue date's.
- **It moves only inside the transaction that issues,** under the company's lock. If anything fails, the number is still free. So there are no gaps, and two people issuing at once get two numbers in a row.
- **Drafts have no number.** The page says "gets its number when issued".
- **Cancellation invoices** use the invoices' series.
- **Why no gaps:** Swedish law asks for a unique number from a series. German administration says gaps are allowed ([UStAE 14.5 Abs. 10](https://www.steuerschroeder.de/steuergesetze/ustae/14.5)). app.md asks for more than both, because a gap raises questions in an audit.
- **The company module's two locks** get their real answers here (`CompanyDocuments`): any quote or invoice locks the country, and the first issued one locks its number format.

## 8. Issued documents never change

- **The copy:** a sent quote or issued invoice holds everything its PDF prints: the seller's details, the buyer's name and address, the lines, rates, notes and totals. Later changes to the company, the customer or a VAT rate don't reach it.
- **The database refuses too.** Triggers stop every change to a printed column of an issued invoice, and to its lines, as they do for the security log (LOG-4). The payment dates, the link to the customer and the staff's IDs can still change.
- **Why:** both countries' bookkeeping laws want the original to stay readable and unchanged ([§ 146 Abs. 4 AO](https://www.gesetze-im-internet.de/ao_1977/__146.html), [BFL 7 kap. 1 §](https://data.riksdagen.se/dokument/sfs-1999-1078.html), ML 17 kap. 30–32 §§).

## 9. The PDF (T44)

**The library: PDFKit 0.21.0** (MIT, no install scripts). Checked on 2026-12-23:

| | PDFKit 0.21.0 | pdfmake 0.3.16 | pdf-lib 1.17.1 |
|---|---|---|---|
| Licence | MIT | MIT | MIT |
| Last release | November 2026 | December 2026 | 2021 |
| PDF/A-3 | Yes, by its own documentation: [`subset: 'PDF/A-3b'`](https://pdfkit.org/docs/getting_started.html) | Through PDFKit | No |
| Attached files and extra metadata, for e-invoices | `doc.file()` with a relationship, and `appendXML()` | Through PDFKit | Files only |
| Size | 6 dependencies | PDFKit and 12 MB more | 4 dependencies |

- **pdfmake is a layer on top of PDFKit.** It lays out tables, and our one table is small enough to do ourselves.
- **What's proven so far:** PDFKit's documentation and source say it makes PDF/A-3b and attaches files. I haven't run it, because that needs the download this spec asks for. **T44 starts by making one file and checking it with [veraPDF](https://verapdf.org/)** (free, open source). If it fails, the choice comes back to the owner.
- **PDF/A-3b from the first invoice,** so files stay readable for years, and an e-invoice can be attached later without changing the format.
- **The fonts:** Noto Sans Regular and Bold ([OFL 1.1](https://github.com/notofonts/latin-greek-cyrillic)). PDF/A needs the font inside the file, and the app's own Noto Sans is a web version in one variable file that PDF tools handle badly. They cover Latin, Greek and Cyrillic.
- **Characters the fonts lack,** such as Arabic letters in a name, stop issuing with the field named. Otherwise the PDF would show empty boxes. The form says so while typing.

**What's on it**
- The logo, the seller, the buyer, the number and dates, the lines, the net amount and VAT per rate, the total, the notes, how to pay (account, reference, due date) and "Page 1 of 2". Dates, amounts and units follow the PDF's language.
- **No names of staff,** in the text or the file's properties.

**How it's made and kept**
- **Once, right after issuing,** from the copy in §8. The transaction is over by then, so a slow PDF holds nobody up. If making it fails, the invoice is still issued, and the PDF is made when someone first opens it.
- **It's stored and never made again.** Both laws ask for the document as it was sent. A checksum in the database shows whether the file changed.
- **It's encrypted on disk** with `DATA_KEY`, because it holds ID numbers and bank details (DB-3). It lies under `STORAGE_DIR/uploads/sales/<company>/<random name>`, so the nightly backup includes it, and the orphan sweep covers it.
- **It's served** only through its route, after the permission check, as a download with `nosniff` and `no-store`.
- **Drafts have no PDF.** A draft that looks like an invoice could be paid by mistake, and in Germany its VAT could be owed (§ 14c UStG). The page shows a preview instead.
- **Under 3 seconds,** measured with 100 lines in T44, and on Hostinger after the first deploy.

**As built in T44 (2026-12-24):**
- **veraPDF passes** as PDF/A-3b, for both countries, with and without the exemption, in the three languages, and with a PNG and a JPEG logo. So PDFKit stays.
- **The page and the PDF print the same.** `src/shared/sales/printout.ts` works out every word, date and amount once, and both draw from it.
- **Sending a quote is stopped by the same characters as issuing.** The form marks them while someone types, and says which ones. The document's page lists the field and its page: the document, the customer or the company.
- **A file that was changed, swapped or lost is refused** (500 `PDF_DAMAGED`) and logged as `document_file_refused`. No new one is made without anyone noticing: the right file has to come back from a backup. The page says what's wrong, and still shows the document.
- **The database locks the file too:** an issued invoice's row lets its file name and checksum be written once, and never changed (migration 0023).
- **The logo is the company's at the moment the PDF is made.** It's printed at most 667 × 234 pixels: a larger PNG is made smaller first, so the files stay small. A JPEG goes in as it is. One in CMYK colours can't be in the PDF, and the company page says so.
- **The company's own details are at the foot of the first page,** as on a business letter. When they're too long for that, they come last. Every page has the document's number and "Page 2 of 3", and a table that goes on repeats its headings.
- **A file is called** `Faktura-F-2026-0001.pdf`: the document's word in its language, and its number. A slash in a number becomes a hyphen.
- **A download manager,** such as IDM, can take the file over from the browser. The page then gets nothing, and shows no error.

## 10. German e-invoices

- **The rule:** German businesses must send each other structured e-invoices. PDFs are still allowed until **2026-12-31**, and until **2027-12-31** for companies with at most €800,000 turnover the year before ([§ 27 Abs. 38 UStG](https://www.gesetze-im-internet.de/ustg_1980/__27.html)). Exempt: Kleinunternehmer, invoices up to €250, and private customers.
- **V1 makes PDFs only** (Open question 1). It's honest about it: when a German company that isn't a Kleinunternehmer invoices a German business more than €250, the review says from when a PDF isn't enough. After that date it asks for a confirmation, as for customers abroad. The dates and the condition live in `jurisdiction`.
- **As built in T43:** the dates go by the day of supply too. What was done in 2026 but is invoiced in 2027 is covered by neither exception, so the review asks for the confirmation then. A sale that's wholly exempt from VAT under § 4 Nr. 8–29 UStG needs no e-invoice.
- **The way there is open:** PDF/A-3 files (§9), units from a fixed list (§4), and a complete copy of each invoice (§8) are what ZUGFeRD needs.
- **Public authorities** need e-invoices as well, in Sweden for their procurements ([lag 2018:1277](https://data.riksdagen.se/dokument/sfs-2018-1277.html)). The app can't know that a customer is one, so the review says it for every company.

## 11. How long documents are kept

| | Sweden | Germany | Kept in the app |
|---|---|---|---|
| Invoices and cancellations | 7 years after the year in which the **financial year** ended ([BFL 7 kap. 2 §](https://data.riksdagen.se/dokument/sfs-1999-1078.html)) | 8 years after the year of issue ([§ 14b UStG](https://www.gesetze-im-internet.de/ustg_1980/__14b.html)) | **To the end of the 8th year** after the year of issue, in both |
| Accepted quotes | as above | 6 years, as a business letter ([§ 147 AO](https://www.gesetze-im-internet.de/ao_1977/__147.html)) | 8 years in Sweden, 6 in Germany, from the year they were accepted |
| Other sent quotes | — | — | 2 years after "valid until" |
| Drafts | — | — | Until someone deletes them |

- **Why 8 years in Sweden:** the app doesn't know the company's financial year. An invoice from December can belong to a year that ends in April, which adds a year. A first financial year can be up to 18 months long and end later still. Then the company keeps its export.
- **The nightly job** deletes what's past its date, with its PDF: the privacy registry's `expire`, which was waiting for this module. The dates come from `jurisdiction`.
- **Where they're kept:** Hostinger's server is in an EU country, which may be another than the company's own. Sweden allows that when the company tells Skatteverket (BFL 7 kap. 3 a §), and Germany allows it within the EU (§ 146 Abs. 2a AO). A hint on the company page, next to the invoice numbers, says so, and COMPLIANCE.md records it.

## 12. Deletion, exports and notifications

**Deleting a customer**
- Drafts and quotes that weren't accepted are deleted with their PDFs.
- **Issued invoices and accepted quotes stay unchanged** until the dates in §11: the law requires it (GDPR Art. 17(3)(b)). Only the link to the customer is emptied. The deletion page says how many, and until when.

**Deleting a person** empties "created by", "issued by", "confirmed by" and "marked paid by". The documents don't change, because no staff name is on them.

**Deleting the company** deletes everything, files included. The Owner has to export first (SPEC-privacy), and the page says that the law still wants the invoices kept.

**Exports**
- **The company's:** all documents, as data and PDFs.
- **A customer's:** their quotes and invoices, with the PDFs.
- **A person's:** which documents they created, issued or marked paid, by number and date.

**The staff notice** gains a section, **quotes and invoices you worked on.**

**A new notification,** `invoice.overdue`: "F-2026-0047 is overdue". The params hold nothing, and the number is looked up with the reader's rights. (T45)

## 13. Data

**`quotes`, `quote_lines`** (T42) and **`invoices`, `invoice_lines`** (T43). The main columns of `invoices`:

| Column | Notes |
|---|---|
| `id`, `company_id` | A random UUID, and the company (TEN-1) |
| `kind` | Invoice or cancellation (T45) |
| `number` | Empty for a draft. Unique per company |
| `customer_id` | Emptied when the customer is deleted |
| `quote_id`, `cancels_invoice_id` | Each unique, so nothing is converted or cancelled twice. Cancelling an invoice empties its `quote_id` |
| `cancels_number`, `cancels_dated_on` | The number and date a cancellation prints of the invoice it cancels (T45) |
| `language`, `reference`, `text`, `payment_terms_days` | §3, §5 |
| `supply_from`, `supply_to`, `dated_on`, `due_on` | Dates. `dated_on` is the issue date, and the day a draft was started |
| `seller` | The copy of the company's details, **encrypted** and bound to this row |
| `buyer_name`, `buyer_address` | The copy of the buyer's |
| `net`, `vat`, `total`, `vat_per_rate` | Whole öre or cents |
| `confirmed` | What had to be confirmed (§5, §10): VAT for a buyer abroad, or a PDF where the law asks for an e-invoice. It's never both. Who and when are `issued_by` and `dated_on` |
| `keep_until` | The last day it stays (§11) |
| `paid_on`, `repaid_on`, `overdue_notified_at` | §6 (T45) |
| `pdf_file`, `pdf_sha256` | The PDF's random file name and its checksum (§9, T44). `quotes` has them too |
| `created_by`, `issued_by`, `paid_by` | Emptied when that person is deleted |
| `created_at`, `updated_at` | |

**`document_counters`** (T42): `company_id`, `kind`, `year` (0 when the format has no year), `last`.

- **Encrypted:** the seller's copy (ID numbers and bank accounts; a sole trader's Swedish org. number is their personnummer) and the PDFs.
- **Not encrypted:** the buyer's name and address, as in `customers`, because the list searches them. The amounts, because reports add them up.
- **COMPLIANCE.md** gains a row for every column (DB-6).

## 14. Routes

Reading needs `sales:read` and changing needs `sales:write`, unless the table says otherwise.

| Route | Does |
|---|---|
| `POST /api/c/:ws/quotes/search`, `POST …/invoices/search` | One page of 50: text, status, customer, year. A POST, because the text is often a name |
| `GET …/quotes/basis` | What the form needs before there's a quote: the company's day, whether it's exempt from VAT, and which of its details are missing (T42). The company page itself is for Owners only, and Managers write quotes too |
| `GET …/quotes/:id`, `GET …/invoices/:id` | One document |
| `POST …/quotes`, `PUT …/quotes/:id`, `DELETE …/quotes/:id` | Drafts only. The same three for invoices |
| `POST …/quotes/:id/send` | `{ updatedAt, total }`: number, copy, PDF. Both only prove what the person saw |
| `POST …/quotes/:id/answer` | `{ from, to }`: accepted, rejected, or undone |
| `POST …/quotes/:id/copy`, `POST …/invoices/:id/copy` | A new draft with the same lines |
| `POST …/quotes/:id/invoice` | An invoice draft from an accepted quote |
| `GET …/invoices/:id/review` | What's missing, the totals, and the confirmations needed |
| `POST …/invoices/:id/issue` | `{ updatedAt, printed, confirmed }`: the version, the fingerprint and the confirmation from the review (§5) |
| `POST …/invoices/:id/payment` | The payment date, or none. For a cancellation, the repayment date |
| `POST …/invoices/:id/cancel` | `invoices:cancel` and a fresh code (§6) |
| `GET …/quotes/:id/pdf`, `GET …/invoices/:id/pdf` | The PDF |

- **Refusals:** 409 `CHANGED_MEANWHILE`, `ALREADY_ISSUED`, `CUSTOMER_DELETED`, `ALREADY_CANCELLED`, `ALREADY_INVOICED`. 422 `NOT_READY` with the names of the fields that are missing or that a PDF can't show, or `CONFIRMATION_NEEDED`. 500 `PDF_DAMAGED` (§9).
- **No new rate limits.** Each PDF is made once, so the general limits are enough (RATE-1).

## 15. What the approval covers (approved 2026-12-23)

1. **New sensitive data (GEN-2):** copies of the company's ID numbers and bank details (encrypted), the buyer's name and address, amounts and payment dates, and PDFs on disk (encrypted). They're kept for 6 to 8 years, as the law requires.
2. **Two packages:** `pdfkit` 0.21.0, and `@types/pdfkit` for development. Both MIT and free. T44 adds their DEP-3 review notes.
3. **Two font files:** Noto Sans Regular and Bold, OFL 1.1, downloaded from the Noto project's GitHub in T44.
4. **veraPDF,** a free checker, run in T44. It isn't part of the app.
5. **Two new fields for Swedish companies:** "Aktiebolag" and "Seat" (§5).

## 16. Pages

- **`/quotes` and `/invoices`:** the list with search and filters. On phones, each document is a card.
- **`/quotes/new`, `/invoices/new` and `…/:id/edit`:** one form for both, with the lines, the live totals and what's still missing.
- **`/invoices/:id/issue`:** the review page.
- **`/quotes/:id` and `/invoices/:id`:** the document as it's printed, its status, and the next step as the main button.
- **An Employee** who opens one of these addresses reads that the page isn't part of their role. The server refuses the data on its own (ADM-1).
- **Every page** has loading, empty and error states, all four languages, Arabic mirrored with amounts and numbers left to right, and follows DESIGN.md. Leaving a changed form asks first.

## 17. Threat model (GEN-1)

**Where untrusted data enters:** every text field, amounts and dates, the search text, the IDs, and the logo that goes into the PDF.

**What's worth stealing or breaking:** money (payments sent to another account), customers and their prices, ID and bank numbers, and the books themselves.

| STRIDE | Abuse | Defence | Test |
|---|---|---|---|
| Spoofing | Issuing or cancelling from another site | The CSRF token on every change (SES-3) | 403 without it |
| Spoofing | Someone at an Owner's open computer cancels invoices | A fresh 2FA code (ADM-2) | Without one, nothing is cancelled |
| Tampering | The browser sends totals, a VAT percentage, a number or an issue date | The strict schema refuses them, and the server works them out (INP-4) | 422, and the stored totals are the server's |
| Tampering | A negative, huge or fractional quantity or price | Whole numbers within limits | Every limit is 422, one step past it |
| Tampering | Changing an issued invoice through any route | Drafts only, checked on the locked row | 409 on every route |
| Tampering | A bug or a careless migration changes an issued invoice | The database's triggers (§8) | A direct `UPDATE` fails |
| Tampering | The PDF is swapped on disk | Encryption bound to the invoice, and the checksum | A changed or swapped file is refused and logged |
| Tampering | Two people issue, convert, pay or cancel at once | The company's lock, unique columns, and the version seen | 20 invoices at once get 20 numbers in a row. A second cancellation is 409 |
| Tampering | An attacker changes the bank account so payments go to them | Bank details need a fresh code, and every Owner gets an email (SPEC-company §8). The review shows the account, and issuing compares it (§5) | The review shows the current account, and one that changed since then stops the invoice (409) |
| Repudiation | "I never marked it paid" | The security log records issued, paid, unpaid and cancelled, with who, when and which invoice by its ID, without amounts or names | One event for each |
| Information disclosure | An Employee or another company opens an invoice or a PDF by its ID | The permission and the scoped data layer on every route, the PDF's included | 403 for an Employee, 404 for another company, in the tenancy sweep |
| Information disclosure | PDFs read from the disk or a backup | Encrypted files, random names, outside the web folder | The file on disk isn't a PDF, and its name says nothing |
| Information disclosure | Names or amounts in logs or addresses | LOG-2, and search by POST | The log scan after each step finds none |
| Information disclosure | A PDF tells more than it should | A fixed list of what's printed. No staff names, internal IDs or paths | The file's text and properties hold none |
| Information disclosure | Script or formulas in a description | React escapes text, the PDF draws plain text, and the export defuses formulas (INP-2) | The INP-2 strings show as typed on the page, in the PDF and in the CSV |
| Information disclosure | A description makes the server fetch a file or an address into the PDF | PDFKit draws text and one image, which is the logo already checked on upload (INP-5). Nothing is fetched | A description with a path and a URL prints as text |
| Denial of service | Huge documents, or endless PDFs | 100 lines, capped texts, one PDF per document, the general limit | 100 full lines stay under 3 seconds |
| Denial of service | A logo made to use up memory or time in every PDF | At most 1 MB and 4,096 pixels a side (SPEC-company §6). It's never read further than the size its header gives, and it's made smaller once and kept ready (T44) | One that holds more or less than it says isn't printed, and the document still goes out |
| Denial of service | Slow lists | Indexes and pages of 50 | Under 300 ms (p95) with 10,000 invoices |
| Elevation of privilege | A Manager cancels an invoice | `invoices:cancel` on the server | 403, logged |
| The law | A deleted customer takes invoices with them, or invoices stay for ever | The rules in §11 and §12 | Deletion and expiry tests with the real rows and files |

## 18. Tests

- **Unit (100% for `jurisdiction`):** the worked examples; the required fields for each country, with and without the exemption, an aktiebolag, a GmbH, F-skatt and exempt lines; the keep-until dates; the e-invoice notice on both sides of each date and €250; rates by supply date around 1 April 2026.
- **API with a real database:** the matrix; the tenancy sweep; every missing field, one by one; 20 at once for gapless numbers, and a failure in the middle that leaves no gap; the locks and triggers; conversion, copy and cancellation; payments; the nightly job; the deletions, exports and expiry.
- **PDF (T44):** for both countries, with and without the exemption, in three languages, the text is read back from the file and every required field is found (app.md §12, criterion 3). veraPDF passes. 100 lines, the longest texts, a missing logo and a missing glyph.
- **Speed:** 10,000 invoices and 10,000 customers, with as many in another company, within 300 ms (p95).
- **Browser:** quote → accepted → invoice → issued → PDF → paid → cancelled, for a Swedish and a German company; the missing-field list and its links; an Employee who finds no such page. In English and Arabic at 1440 and 375 px, with axe-core.
- **Data:** the seed gains fictional quotes and invoices in every status for both demo companies.

## 19. Boundaries

- **Always:** work out money on the server; take the country's rules from `jurisdiction`; issue, number and lock in one transaction; keep names and amounts out of logs.
- **Ask first:** a change to what an invoice prints; sending anything to a customer; another PDF library; a shorter time to keep documents.
- **Never:** change or delete an issued invoice before its date; reuse or skip a number; make an invoice PDF of a draft; accept a total from the browser.

**Project structure**

```
src/shared/sales/                the schemas, lines and limits, statuses, what's missing, what's printed
src/shared/jurisdiction/         the seat rule, keep-until dates, the e-invoice notice
src/server/db/schema/sales.ts
src/server/modules/sales/        documents.ts (what both kinds share), quotes.ts, invoices.ts, numbers.ts,
                                 routes.ts, invoice-routes.ts, retention.ts, personal-data.ts, seed.ts;
                                 pdfs.ts (making and keeping the PDFs), pdf-routes.ts and pdf/ (drawing);
                                 cancel.ts (T45)
data/fonts/                      Noto Sans, for the PDFs
src/client/modules/sales/        the lists, the form, the review, one document
```

## 20. Not in V1

- Structured e-invoices: ZUGFeRD, XRechnung and Peppol (§10).
- Emailing documents from the app, payment reminders and late fees.
- Reverse charge, sales within the EU, exports, margin schemes and self-billing.
- Invoices before delivery, part payments, deposits and final invoices.
- Partial credits: a cancellation is always for the whole invoice.
- ROT and RUT deductions (Sweden), Skonto (early-payment discount, Germany), and rounding to whole kronor.
- OCR numbers, payment QR codes, and matching bank payments.
- A list of products and prices, recurring invoices, and other currencies.
- Tagged PDFs for screen readers. The page itself is accessible.

## 21. Changes to app.md and the other specs (made on approval, 2026-12-23)

- **app.md §5, sales:** the statuses, the supply date, who's told about overdue invoices, and what a cancellation of a paid invoice does.
- **app.md §6:** the PDF library is PDFKit.
- **app.md §13:** the items in §20 that aren't there yet, with ZUGFeRD first.
- **SPEC-jurisdiction:** rates by the day of supply, the aktiebolag's details, the keep-until dates.
- **SPEC-company:** the two Swedish fields.
- **SPEC-privacy:** `expire` runs from T43 on.

## 22. Open questions

All five were decided on 2026-12-23, with the recommendations.

1. **German e-invoices** (§10). Recommended: **after V1, as the first extension.** The small businesses this app is for can send PDFs until the end of 2027, and the files are ready for it. The alternative is ZUGFeRD in V1, as an extra task after T45. It would be a strong thing to show on a CV, but it needs its own rules, tests and checker.
2. **Sending documents by email from the app** (§3). Recommended: **no, people download the PDF and send it themselves.** Mail to strangers could be misused for spam, above all once the public demo exists, and it's a new use of customers' data. The alternative is a "Send" button for Owners and Managers, with its own limits, and switched off in the demo.
3. **Customers in another country** (§5). Recommended: **explain and ask for a confirmation.** Domestic VAT is sometimes right, for example for goods handed over in the shop. The alternative is to refuse them until reverse charge exists, which is safer but blocks correct invoices.
4. **Cancelling an invoice that's already paid** (§6). Recommended: **allow it, and show "To repay" until the money is returned.** The monthly figures then stay right. The alternative is to undo the payment first, which would hide that money came in.
5. **How long documents are kept** (§11). Recommended: **8 years for invoices in both countries, and 2 years for quotes that came to nothing.** The alternative is asking each company for its financial year, which gives exact dates in Sweden but adds a setting few people understand.

## 23. Acceptance criteria (app.md §5, sales)

- [x] **Quotes:** a customer, line items (description, quantity, unit, net unit price, VAT rate from the company's country) and a valid-until date. Status is draft, sent, accepted, rejected or expired. (T42)
- [x] An accepted quote converts to an invoice with the same lines. (T43)
- [x] **Invoice numbers** follow the company format and have no gaps. A number is assigned only when the invoice is issued. (T43)
- [x] **Required fields:** an invoice can't be issued while any field the country requires is missing, and the app lists what's missing. (T43)
- [x] **Small-business exemption:** no VAT lines, and the invoice carries the country's legal note. (T43, T44)
- [x] **Totals:** the server calculates all totals in whole öre or cents using `jurisdiction`. (T42, T43)
- [x] **PDF:** in English, Swedish or German, with the company logo, in under 3 seconds. Every required field is found in the file for both countries, with and without the exemption. (T44)
- [x] **Payment status:** open, then paid with the payment date, and overdue once the due date passes. Owners and Managers are told once. (T45)
- [x] **Locking:** issued invoices can't be edited, not even in the database. The Owner cancels one with a cancellation invoice that has its own number and names the original. (T43, T45)
- [x] The lists answer within 300 ms (p95) with 10,000 customers and 10,000 invoices. (T43)
