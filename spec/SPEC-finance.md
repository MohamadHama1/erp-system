# Spec: finance — V1

- **Module:** `finance` (app.md §4). Tasks T50 and T51 in `tasks/todo.md`.
- **Status:** approved by the owner on 2026-12-25 ("Approve both"), with the recommendations for the five open questions. This is the approval for the items in §13: the new personal and financial data and the new kind of upload (GEN-2), the right `expenses:approve`, the country lock, and the two new kinds of notification. T50 and T51 are built (2026-12-26, §22 and §23).
- **Builds on:** SPEC-company (the VAT exemption, the checks for uploaded images), SPEC-sales (paid and repaid invoices, encrypted files), SPEC-jurisdiction (VAT rates, money, how long records are kept), SPEC-identity (members and roles), SPEC-notifications and SPEC-privacy.

## 1. Objective

People hand in what they bought for the company, with a photo of the receipt. An Owner or Manager approves it and pays them back. The company then sees what came in, what went out and what's left, month by month.

**What success looks like:** an Employee photographs a receipt in the shop and is done in a minute. A Manager approves it from the bell, pays it back, and the month's profit is right.

**User stories:**
- **An Employee:** "I take a photo of the receipt, fill in four things and see when I've got my money back."
- **A Manager:** "I see what waits for me, with the receipt next to the amount, and nobody can change it afterwards."
- **An Owner:** "One page tells me what each month earned, and I know which expenses aren't counted yet."

## 2. Decisions this spec builds on

- **app.md §5, finance:** what an expense records, a photo or PDF as receipt (INP-5), income from paid invoices by payment date, and the overview as a chart and a table.
- **app.md §2:** this isn't certified accounting software. The overview is an overview, by the day money moved.
- **The permission matrix:** Owners and Managers handle all expenses, Employees submit and see their own. Only Owners and Managers see the overview (`finance:read`).
- **SPEC-sales §6:** when a paid invoice is cancelled, the payment counts in its month and the repayment in its own.
- **app.md §13:** categories, a VAT return and accounting exports come later.

**What the laws say,** read on 2026-12-25. The values go into `jurisdiction`, with these sources:

| | Sweden | Germany | What the app does |
|---|---|---|---|
| How long a receipt is kept | 7 years after the year in which the financial year ended ([BFL 7 kap. 2 §](https://data.riksdagen.se/dokument/sfs-1999-1078.html)) | 8 years ([§ 147 Abs. 3 AO](https://www.gesetze-im-internet.de/ao_1977/__147.html)) | To the end of the 8th year after the expense, in both |
| A receipt that came as a file | Kept in the format it came in (BFL 7 kap. 1 §) | The same ([GoBD Rz. 131](https://ao.bundesfinanzministerium.de/ao/2026/Anhaenge/BMF-Schreiben-und-gleichlautende-Laendererlasse/Anhang-33/anhang-33.html)) | A PDF is stored byte for byte. An image is converted (§7), so its file should be kept as well |
| A photo instead of the paper | Allowed since July 2024, if nothing can change or get lost (BFL 7 kap. 6 §) | Allowed, if it matches the paper and the company has written down how it does it (GoBD Rz. 130, 136 and 140) | The form asks people to **keep the original too**, on paper or as a file |
| Corrections | It must show when and by whom (BFL 5 kap. 5 and 9 §§) | What was there before must stay readable ([§ 146 Abs. 4 AO](https://www.gesetze-im-internet.de/ao_1977/__146.html)) | An approved expense never changes. It's cancelled, and a new one made (§4) |
| Counting by payment day | Allowed up to SEK 3 million turnover, with what's unpaid added at the end of the year (BFL 5 kap. 2 §) | Allowed for companies that needn't keep books ([§ 4 Abs. 3](https://www.gesetze-im-internet.de/estg/__4.html) and [§ 11 EStG](https://www.gesetze-im-internet.de/estg/__11.html)) | The overview counts that way (§8) |
| Without the buyer's name on it, the VAT can be deducted up to | SEK 4,000 ([ML 17 kap. 26 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/mervardesskattelag-2023200_sfs-2023-200/), [Skatteverket](https://www.skatteverket.se/foretag/moms/saljavarorochtjanster/momslagensregleromfakturering.4.58d555751259e4d66168000403.html)) | €250 ([§ 33 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__33.html)) | A hint in the form above that amount |
| With the small-business exemption | As a rule, no VAT can be deducted ([Skatteverket](https://www.skatteverket.se/foretag/moms/momsregistrering/ivissafallbehoverduinteregistreradittforetagformoms.4.3152d9ac158968eb8fd1efe.html)) | The same ([§ 15 Abs. 2 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)) | The whole amount counts as the expense (§6) |

## 3. An expense (T50)

| Field | Rules |
|---|---|
| Date | The day it was paid. Not in the future, and not so old that the app would already have deleted it |
| Supplier | 1–200 characters |
| Amount | What was paid, VAT included, in the company's currency. From 0.01 to 9,999,999.99 |
| VAT | One of the country's rates on that day, or **No VAT to deduct** |
| What it was for | 1–500 characters |
| Paid by | The company, or a person |
| Receipt | One photo or PDF. Can be left out (§7) |

- **Something bought in another currency** goes in with the amount that left the account.
- **A receipt with two VAT rates** becomes two expenses in V1. The form says so.
- **A hint above the text:** "Owners and Managers can read this. Leave out private details."
- **An Employee** chooses between "The company" and themselves. Owners and Managers can choose any active person.
- **Two people at once:** every change names the version it started from (409 `CHANGED_MEANWHILE`).

## 4. From sent to approved (T50, Open question 1)

| Status | What it means | What can happen |
|---|---|---|
| **Waiting** | Handed in, not looked at yet. Doesn't count in the overview | Whoever entered it changes or deletes it. An approver approves or rejects it |
| **Approved** | Counts in the overview. **Can't be changed or deleted any more** | An approver cancels it, with a reason |
| **Rejected** | With a note of up to 300 characters, if the approver writes one | Whoever entered it changes it, which sends it again, or deletes it |
| **Cancelled** | It was approved and turned out wrong. Stays, with who, when and why. Doesn't count | **Copy to a new expense** starts the corrected one, with the same receipt |

**Who approves**

| Entered by | Paid by the company, or by someone else | Paid by themselves |
|---|---|---|
| An Employee | Waits for an Owner or Manager | Waits for an Owner or Manager |
| A Manager | Approved at once | Waits for an Owner or another Manager |
| An Owner | Approved at once | Approved at once, since there's nobody above them |

- **The rule behind it:** a Manager can do the company's bookkeeping on their own, but nobody except an Owner approves money to themselves.
- **A new right, `expenses:approve`,** for Owners and Managers. The server checks the table above as well.
- **An approver approves what they saw.** If the amount or the receipt changed in the meantime, it's 409 and the page shows the new version.
- **Why cancel and copy instead of an edit button:** it's what both laws ask of corrections, it's how invoices already work here, and it needs no history of changes.

## 5. Paying people back (T50, Open question 2)

- **An approved expense that a person paid** shows **To pay back** until an Owner or Manager enters the day the money went to them, from the day of the expense to today. Then it shows **Paid back**. It can be undone.
- **A Manager can't mark their own.**
- **The list filters by person and "To pay back"** and shows the sum, so one bank transfer settles several.
- **The app moves no money.** The transfer happens at the bank.
- **It counts once,** in the month of the expense. Paying it back isn't a second expense.
- **Cancelling one that was paid back** keeps the day, and the page says the money still has to come back.

## 6. VAT

- **The browser sends the amount and which rate.** The server works out the VAT inside it, in whole öre or cents (INP-4). At 25%, a receipt of 1,250 kr holds 250 kr of VAT, so the expense is 1,000 kr without it. A receipt's own rounding can differ by one öre.
- **The rate and the VAT** are stored with the expense, so a later change of law changes nothing.
- **"No VAT to deduct"** is for everything where the VAT stays a cost: a purchase without VAT, foreign VAT, or something the law doesn't let the company deduct. The app doesn't judge which that is.
- **A company with the small-business exemption** only has that choice, with the reason next to it.
- **Above SEK 4,000 or €250** with VAT, the form says that the receipt has to be a full invoice in the company's name. It's a hint, not a refusal.

## 7. The receipt (T50, INP-5)

| | Rule |
|---|---|
| Types | The server takes JPEG and PDF, by their content. That's narrower than INP-5. A PNG or WebP can be picked too, and the browser turns it into a JPEG |
| Size | At most 5 MB. Images at most 4,096 px a side, as for the logo |
| How many | One per expense. A PDF can have several pages |
| How often | 20 uploads an hour per person (RATE-1) |
| Altogether | 2 GB per company. That's an estimated 2,000 to 4,000 photos. A demo company gets 10 files of 2 MB, the logo included (SPEC-website §9.6, T24d) |

**Photos**
- **The browser prepares every image:** it turns it upright, makes it at most 2,500 px long and saves it as a JPEG. A phone photo that's too big to send then fits, and stays easy to read. The preview shows the picture that will be sent, and is drawn without loosening the CSP.
- **The server trusts none of that.** It reads the file's own structure, refuses anything malformed, with something appended or in more than 1,000 parts, and drops all metadata, such as where the photo was taken. The code for it exists since T27 (SPEC-company §6), and moves to where both modules can use it.
- **iPhone photos in HEIC format:** Safari turns them into the first type a page asks for, so the form asks for JPEG first ([WebKit bug 292350](https://bugs.webkit.org/show_bug.cgi?id=292350)). Apple doesn't seem to document it, so it needs a check on a real iPhone. Where a browser can't read a photo, the form asks for a JPEG or PDF.

**PDFs**
- **Stored exactly as they came,** which is what both laws ask for. Their own metadata stays too.
- **The server checks the start, the end and the size, and never opens them.** A PDF can hold scripts or attachments, and nothing free can find all of them reliably. Refusing attachments would also refuse German ZUGFeRD invoices.
- **So a PDF is only ever downloaded,** never shown inside the app: `Content-Disposition: attachment`, `nosniff` and a CSP of its own that allows nothing. What's left is the same risk as a PDF in an email. The PDF reader has to handle it.

**Storing and showing**
- **Encrypted with `DATA_KEY`,** each tied to its own expense, under a random name in `STORAGE_DIR/uploads/finance/<company>/`, with a checksum. That's how invoice PDFs are kept since T44. The person's own file name is never used.
- **A photo shows on the expense's page.** Only people who can open the expense get the file.
- **The expense is saved first, then the receipt is sent.** If the second part fails, nothing typed is lost: the page says **No receipt** and offers to try again.
- **A missing receipt can be added later,** even to an approved expense, by whoever entered it or an approver. The page then says when and by whom. Once an expense is approved, its receipt can't be replaced or removed.
- **An approver sees "No receipt"** before they decide.

## 8. The monthly overview (T51)

- **Twelve months of one year,** this year first, with the earlier years that have figures. Each month has income, expenses and profit, and the year has a total. Months that haven't come yet stay empty, and the current one says "so far".
- **Income** is every invoice by the day it was paid. A repayment counts against the month it was repaid in (SPEC-sales §6).
- **Expenses** are the approved ones, by the day they were paid.
- **Everything is without VAT** (Open question 3). VAT a company collects belongs to the tax office, so counting it would make a good month look better than it was. What can't be deducted counts as part of the expense.
- **The page says what isn't in it:** how many expenses wait for approval, and that wages, taxes and anything else not entered here are missing. It's no tax return.
- **A month leads to its expenses.**
- **The database adds up whole öre or cents,** and the answer has nothing but the sums.

**The chart** (Open question 4)
- Two bars a month for income and expenses, and a line for profit, which can go below zero. The three differ in shape as well as colour.
- **The table under it has the same numbers,** so nobody depends on the chart. For a screen reader the chart is one sentence, and the table is the content.
- In Arabic the months run from right to left.
- **Drawn as SVG in our own component,** instead of with Recharts, which app.md §6 named. Recharts 3.11.3 is free (MIT), but it brings ten packages, Redux Toolkit among them, for a chart of 36 numbers. We'd also have to set up the mirrored direction ourselves.

## 9. Finding expenses (T50)

- **The list** opens on what's waiting for Owners and Managers, and on their own expenses for Employees. Newest first, 50 a page, with the number and the sum of everything that matches.
- **Filters:** status, to pay back, month and person. They're in the address as codes and IDs.
- **Search** looks in the supplier and what it was for. The text goes in the request's body, never in the address (LOG-2), as for customers.
- **Speed:** within 300 ms (p95) with 10,000 expenses. The overview too, with 10,000 invoices next to them.

## 10. Notifications, keeping, export and deletion

**Notifications** (Open question 5)

| Type | To | Text |
|---|---|---|
| `expense.sent` | Everyone who can approve it | "Kim Lind sent an expense", then "Kim Lind sent 5 expenses" |
| `expense.rejected` | Whoever entered it | "Anna Berg rejected an expense: Bygghuset" |

- **One line per sender,** so 20 receipts after a trip don't fill the bell. It leads to that person's waiting expenses.
- **No amounts** in the bell or in what's stored for it.

**How long they're kept**

| | Kept |
|---|---|
| Approved and cancelled | To the end of the 8th year after the expense, in both countries (§2) |
| Rejected | One year after the decision |
| Waiting | Until someone decides or deletes it |

The nightly job deletes what's past its date, with its receipt. The dates come from `jurisdiction`.

**The company's country is locked once there's an expense,** as it is by a quote or an invoice: the amounts and VAT rates belong to that country (SPEC-company §7).

**Deleting a person** deletes their waiting and rejected expenses. The approved and cancelled ones stay, because the law asks for them, and show "A former member" (GDPR Art. 17(3)(b)). A receipt can still have a name on it. The page asks the Owner to decide on what's waiting and pay back what's open first.

**Exports**
- **A person's:** the expenses they entered or paid, with the receipts.
- **The company's:** everything, with the receipts decrypted, named by date and a number.
- **A customer's:** nothing. Expenses aren't linked to customers.

**The staff notice** gains a section, **your expenses:** what's stored, why, who sees it and for how long.

## 11. Data (T50)

**`expenses`**

| Column | Notes |
|---|---|
| `id`, `company_id` | A random UUID, and the company (TEN-1) |
| `spent_on`, `supplier`, `description` | §3 |
| `amount`, `vat_rate`, `vat_amount` | Whole öre or cents, and basis points. Worked out on the server |
| `paid_by`, `paid_by_user_id` | The company or a person, and who. The second is emptied when they're deleted |
| `status`, `reason` | §4. The note with a rejection, or why it was cancelled |
| `created_by` | From the session. Emptied when they're deleted |
| `decided_by`, `decided_at`, `cancelled_by`, `cancelled_at` | |
| `repaid_on`, `repaid_by` | §5 |
| `receipt_file`, `receipt_type`, `receipt_bytes`, `receipt_sha256`, `receipt_added_by`, `receipt_added_at` | §7. The name is ours, and random |
| `keep_until` | Set when it's approved |
| `created_at`, `updated_at` | |

- **The overview needs no table.** It's added up from expenses and invoices each time.
- **COMPLIANCE.md** gains a row for every column (DB-6), and the receipts.

## 12. Routes

| Route | Who | Does |
|---|---|---|
| `POST /api/c/:ws/expenses/search` | `expenses:read` | One page of the list, with the number and the sum (§9) |
| `GET /api/c/:ws/expenses/basis` | `expenses:write` | What the form starts from: whom the asker can name as the one who paid, today at the company, and whether it's exempt from VAT |
| `GET /api/c/:ws/expenses/:id` | `expenses:read` | One expense, and what the asker may do with it |
| `POST /api/c/:ws/expenses`, `PUT …/:id` | `expenses:write` | Adds or saves one. A new one can take the receipt of a cancelled one |
| `DELETE /api/c/:ws/expenses/:id` | `expenses:write`, §4 | Deletes a waiting or rejected one with its receipt |
| `PUT` and `DELETE …/:id/receipt` | `expenses:write`, §7 | The file itself is the body, as for the logo |
| `GET …/:id/receipt` | `expenses:read` | The receipt |
| `POST …/:id/approve`, `POST …/:id/reject`, `POST …/:id/cancel` | `expenses:approve`, §4 | Decides, or cancels |
| `PUT` and `DELETE …/:id/repayment` | `expenses:approve`, §5 | Enters or removes the day it was paid back |
| `GET /api/c/:ws/finance/overview?year=` | `finance:read` | Twelve months |

- **For an Employee, an expense that's neither entered nor paid by them** is 404, the same as one that doesn't exist.
- **Doing something its status doesn't allow** is 409 `EXPENSE_LOCKED`.
- **The upload has its own limits** (§7). Everything else keeps the general ones.

## 13. What the approval covers (approved 2026-12-25)

1. **New personal and financial data (GEN-2):** who bought what, when and where, what they're owed, and photos of receipts, encrypted. Kept for up to 8 years, as the law requires.
2. **A new kind of upload (GEN-2):** JPEG and, for the first time, PDF, up to 5 MB each and 2 GB per company. All within INP-5 and RATE-1.
3. **A new right, `expenses:approve`,** for Owners and Managers.
4. **The country is also locked by an expense.**
5. **Two new kinds of notification** (Open question 5).
6. **No new packages and no third-party service.**

## 14. Pages

- **`/expenses`:** two tabs, **Expenses** and, for Owners and Managers, **Overview** (`/expenses/overview`). On phones, each expense is a card.
- **`/expenses/:id`:** the receipt next to the facts, with the next step as the main button. **`/expenses/new`** and **`/expenses/:id/edit`** share one form, which starts with the photo.
- **On a phone, one tap opens the camera or the photo library,** and the form fits a thumb.
- **Every page** has loading, empty and error states, all four languages, Arabic mirrored with amounts left to right, and follows DESIGN.md. Leaving a changed form asks first.

## 15. Threat model (GEN-1)

**Where untrusted data enters:** the uploaded file above all, then the text fields, the amounts, the filters, and the IDs of expenses and people.

**What's worth stealing or breaking:** money paid out for something nobody bought, receipts that show where people were, what the company earns, and the server itself through a crafted file.

| STRIDE | Abuse | Defence | Test |
|---|---|---|---|
| Spoofing | Approving an expense from another site | The CSRF token on every change (SES-3) | A request without it is 403 |
| Spoofing | Handing one in under a colleague's name | Who entered it comes from the session. An Employee can only name the company or themselves | 422 for each |
| Tampering | An Employee approves their own, or a Manager pays themselves | §4's table on the server, for approving and for paying back | 403 for each, and nothing changed |
| Tampering | Raising the amount or swapping the receipt after it was approved | An approved expense accepts neither, and the update itself carries the condition | 409, and the row and the file are the same |
| Tampering | Changing it just before the approver clicks | Approving names the version they saw | 409, and it's still waiting |
| Tampering | Sending a VAT amount, a negative amount or a rate of the other country | The server takes the amount and the rate's name, and works out the rest (INP-4) | 422 for each |
| Tampering | A changed or swapped file on the disk | Encrypted, tied to its expense, with a checksum | Refused, and in the security log |
| Repudiation | "I never approved that" | Approving, rejecting, cancelling and paying back are in the security log, by the expense's ID, without amounts or names | Each event is there |
| Information disclosure | An Employee opens a colleague's receipt by its ID | The same reach for the file as for the expense | 404 |
| Information disclosure | An Employee learns the company's figures | `finance:read`, and sums only over their own expenses | 403, and the list's sum is theirs |
| Information disclosure | The place where a photo was taken | Metadata removed in the browser and again on the server | A photo with a position comes back without it |
| Information disclosure | Receipts read from the disk or a backup | Encrypted (DB-3), with the key in neither | The stored bytes hold nothing of the file |
| Information disclosure | Suppliers or amounts in logs or addresses | LOG-2; the search goes in the body | The log scan after each change finds none |
| Information disclosure | Another company's expenses | The scoped data layer (TEN-1) | The tenancy sweep over the new table and routes |
| Information disclosure | Script or a formula in a text field | React escapes text; the CSV export defuses formulas (INP-2) | The INP-2 strings show as typed everywhere |
| Elevation of privilege | A program, SVG or HTML page named `receipt.png` | The type comes from the content. Served with the stored type and `nosniff`, a PDF only as a download | INP-5's list: a 6 MB file, an `.exe`, an SVG, a false PDF, and a file with a script appended are all refused |
| Elevation of privilege | A PDF with a script attacks whoever opens it | The server never opens it, and the app never shows it (§7) | It's always served as an attachment |
| Denial of service | A small image that unpacks into gigabytes | The size in the header is checked first, and the server never unpacks one | Refused before the rest is read |
| Denial of service | Filling the disk | 5 MB a file, 20 an hour, 2 GB a company, and forgotten files are swept nightly | One over each limit is refused, with the reason |
| Denial of service | Sending and withdrawing to flood the approvers' bell | Grouped per sender, and the list is capped | Twenty make one line |

## 16. Tests

- **Unit:** the VAT inside an amount, for every rate of both countries, up to the largest amount; who approves what, for every pair of roles; every status and what it allows; the image and PDF checks with real, broken and hostile files; the chart's geometry with losses, zeros and an empty year.
- **API with a real database:** the matrix for every route and role; the tenancy sweep; every INP-5 case; two people at once; the overview against figures worked out by hand, with a cancelled and repaid invoice, both sides of New Year and midnight at the company, and the exemption; each deletion date; a person's export and deletion against the real rows and files; a backup that comes back with its receipts.
- **Speed:** 10,000 expenses and 10,000 invoices, with as many in another company: the list, a search and the overview within 300 ms (p95).
- **Browser:** an Employee hands in a photo on a phone-sized screen; the Manager finds it in the bell, compares, approves and pays it back; a rejected one is corrected and sent again; the overview shows it in the right month. In English and Arabic at 1440 and 375 px, for a Swedish and a German company, with axe-core.
- **Data:** the seed gains fictional expenses in every status, with drawn receipts.

## 17. Boundaries

- **Always:** work out VAT and sums on the server; check the reach for the file as well as the expense; keep amounts, suppliers and file names out of logs.
- **Ask first:** another file type; more than one receipt per expense; reading receipts automatically; an accounting export.
- **Never:** change an approved expense; open or convert a PDF on the server; send a receipt to an outside service; say that the figures are certified or a tax return.

**Project structure**

```
src/shared/finance/                the schemas, statuses, who may decide, the overview's months
src/shared/jurisdiction/           the VAT inside an amount, the limits for small receipts
src/server/files/                  the image checks from T27, and the check for PDFs
src/server/db/schema/finance.ts
src/server/modules/finance/        expenses.ts, decide.ts, receipts.ts, overview.ts, routes.ts, personal-data.ts, retention.ts, seed.ts
src/client/modules/finance/        the list, one expense, the form with the photo, the overview and its chart
```

## 18. Not in V1

- Categories, a VAT return and accounting exports (app.md §13).
- Several VAT rates or receipts on one expense, and money back from a supplier.
- Reading the amount from the photo.
- Receipts as XML e-invoices, such as XRechnung.
- Mileage, daily allowances, budgets and limits per person.
- Expenses that repeat, and linking one to a customer or project to bill it on.
- A supplier list of its own.
- Income that isn't an invoice in the app, and financial years that differ from the calendar year.

## 19. Open questions (answered 2026-12-25)

The owner approved the recommendation for each.

1. **Does an Employee's expense need approval?** (§4) Recommended: **yes, by an Owner or a Manager.** "Submit" in app.md's matrix points that way, and somebody should look before money goes out. The alternative is that everything counts at once. That's simpler, but a typo or a made-up receipt goes straight into the figures.
2. **Does the app track paying people back?** (§5) Recommended: **yes, with one date per expense.** Knowing who paid is of little use without knowing whether they got it back. The alternative is only recording who paid, as app.md says today.
3. **Are the monthly figures with or without VAT?** (§8) Recommended: **without.** Profit then means what the company keeps. The alternative is with VAT, which matches the bank account, but overstates what was earned.
4. **How the chart is drawn** (§8). Recommended: **our own SVG,** without a package. The alternative is Recharts, as app.md §6 planned: more features, ten more packages to keep up to date.
5. **Who hears about expenses** (§10). Recommended: **approvers when one is sent, and the sender when it's rejected.** app.md's list of notifications doesn't have these yet. The alternative is none, and people look at the page.

## 20. Changes to app.md and the other specs (made on approval, 2026-12-25)

- **app.md §5, finance:** approving, paying back, the two new kinds of notification, how long expenses are kept, and figures without VAT. **Permission matrix:** who approves. **§2, assumption 3:** an expense locks the country too. **§6:** the chart. **§13:** what §18 adds.
- **SPEC-company §7:** the country lock.
- **SPEC-jurisdiction:** the VAT inside an amount, and the limits for small receipts.
- **SPEC-identity §10:** the new right.
- **SPEC-notifications §4:** a notification can be about a person's waiting expenses.
- **SPEC-privacy §10:** expenses in the retention table.
- **`tasks/todo.md`:** T50 and T51 match this spec.

**To check at the first deploy:** that Hostinger lets a 5 MB upload through.

## 21. Acceptance criteria (app.md §5, finance)

- [x] An expense records date, supplier, gross amount, VAT rate, description and who paid, with a receipt photo or PDF upload (INP-5). (T50)
- [x] An Employee's expense counts once an Owner or Manager approves it. An approved expense can't be changed, only cancelled. (T50)
- [x] What a person paid shows "To pay back" until the day it was paid back is entered. (T50)
- [x] An Employee sees only expenses they entered or paid, and their receipts. (T50)
- [x] Income comes from paid invoices, by payment date. (T51)
- [x] A monthly overview shows income, expenses and profit for the current year, as a chart and a table, in the company's currency. (T51)
- [x] The list and the overview answer within 300 ms (p95) with 10,000 expenses and 10,000 invoices. (T50, T51)

## 22. As built in T50 (2026-12-26)

What the spec left open, or what building it settled:

**The form**
- The receipt comes first, since that's what someone has in their hand. Its one button opens the phone's own choice between the camera and the photos.
- The VAT inside the amount is shown while typing. The server works it out again when it's saved.
- `jurisdiction` knows the VAT rates from 2023-07-01 in Sweden and from 2021-01-01 in Germany. For an older day only "No VAT to deduct" can be chosen, and the form says why.
- The button says what happens: **Send for approval**, **Save expense** when it's approved at once, or **Send again**.

**The receipt**
- **When sending it fails,** the expense is already saved. Its page keeps the photo in the tab's memory and offers it again, because a photo taken from the form can be nowhere else on the phone. Closing or reloading the page loses it.
- **When an expense is changed,** a new receipt is sent before the rest. If it's refused, nothing else has been saved, and what was typed is still there.
- **A rejected expense:** whoever entered it can also add, replace or remove its receipt, since the receipt can be what was wrong. An approver can't: until it's sent again, correcting it is up to whoever entered it.
- **A receipt whose file was changed or is missing** isn't shown. The page says so, the answer is 500 `RECEIPT_DAMAGED`, and the security log has the expense's ID.
- **When the 2 GB are used up,** the answer is 409 `RECEIPTS_FULL`.

**The list**
- With "To pay back", the filter for a person means whoever paid. Otherwise it's whoever entered or paid it.
- The list, customers, quotes and invoices now share their search field and the code behind it, and the pages of one expense, quote and invoice share theirs.

**Two people at once:** an expense that got its answer while someone was changing it says so, and leads to the expense. It doesn't ask about unsaved changes, since they can't be saved any more.

**Deleting a person:** the page lists how many of their expenses still wait and how many are still to be paid back, with a link to them. It doesn't stop the deletion.

**The demo companies** have expenses in every status. Their receipts are drawn for this project (`data/README.md`).

## 23. As built in T51 (2026-12-26)

What the spec left open, or what building it settled:

**The page**
- It's the second tab of Expenses, at `/expenses/overview`, for Owners and Managers. An Employee has no tabs, and is taken to the expenses.
- The years to choose from are this one and every earlier one with figures. The year is in the address only when it isn't this one.
- **The figures above the chart are its legend.** Pointing at a month, or tapping it, shows that month's figures there instead of the year's.
- A month's expenses lead to the list, with that month and "Approved" chosen.
- In a year without figures the page says so, and shows neither chart nor table.

**The figures**
- **An invoice that was paid and cancelled later** still counts in the month it was paid, because the money did come in. What was paid back counts against the month it went out.
- **An expense without VAT to deduct** counts with its whole amount. That includes every expense of a company with the VAT exemption (§6).
- The database adds up every year each time, so the page always knows which years have figures. With 10,000 invoices and 10,000 expenses it still answers within 300 ms (p95).
- The day an invoice was paid is a day at the company, so midnight and New Year follow its own time zone.

**The chart**
- Income is a filled bar, expenses an outlined one, and profit a line with dots. DESIGN.md has the rules for the next charts.
- **Some chart colours changed.** In Sky the two bar colours were too alike, and in the other four designs some were too bright on a dark card. A test now measures how far apart the two are in every design, also as someone without red or green vision sees them. For the few who can't tell blue from green, the filled and the outlined bar make the difference.
- In Arabic the amounts are on the right, and the table's figures line up on the right too, since they're still read from left to right.

**The demo companies** have a year of paid invoices and expenses, so the overview has something to show. The seed only fills companies that have no invoices or expenses yet.
