# Spec: insights — V1

- **Module:** `insights` (app.md §4). Tasks T53, T54 and T55 in `tasks/todo.md`.
- **Status:** approved by the owner on 2026-12-26 ("Approve it"), with the recommendations for the four open questions. The dashboard (T53), the reports (T54) and the customer's history (T55) are built.
- **Builds on:** SPEC-tasks, SPEC-calendar, SPEC-sales, SPEC-finance (the monthly overview and its chart), SPEC-staff (who approves leave), SPEC-customers and SPEC-identity (roles).

## 1. Objective

Everything a company enters is in the app by now, but spread over eight pages. This module puts it together in three places: what needs attention today, how the business is doing, and everything that has happened with one customer.

**What success looks like:** someone opens the app in the morning and knows within a few seconds what to do first.

**User stories:**
- **An Employee:** "I see my tasks and where I have to be today, and nothing else."
- **A Manager:** "What waits for me is at the top, and one click takes me there."
- **An Owner:** "I know who owes us money and for how long, and which customers the business lives on."
- **Anyone before a call:** "I open the customer and see what we've done for them."

**It only reads.** Nothing can be changed here. Every line leads to the page where it can.

## 2. Decisions this spec builds on

- **app.md §5, insights:** what the dashboard, the reports and the history show.
- **The permission matrix:** the finance overview and reports are for Owners and Managers (`finance:read`), and so are quotes and invoices (`sales:read`). An Employee has neither.
- **app.md §4:** `insights` comes last and is read-only, so no other module depends on it.
- **SPEC-finance §8:** income counts on the day an invoice was paid, without VAT.
- **app.md §6 and SPEC-finance §8:** charts are our own SVG, with a table next to them.
- **app.md §12:** the dashboard shows its main content within 2.5 s on simulated 4G, and the API answers within 300 ms (p95).

## 3. What the figures mean

The same word has to mean the same thing everywhere, or two pages show two different truths.

| Figure | What it is | VAT |
|---|---|---|
| **Income** (Open question 1) | What customers paid, on the day it was paid, less what was paid back. Exactly the monthly overview's income | Without |
| **Open invoices** | Issued, not paid and not cancelled. The amount is what the customers still have to pay | With |
| **Overdue** | The open ones whose due date has passed | With |

- **Income, not "revenue".** app.md said revenue until this spec. The app calls the figure Income since T51, so the dashboard and the reports do too.
- **The two kinds of amount stand next to each other,** so each says "without VAT" or "incl. VAT".
- **Money the company has to pay back** isn't an open invoice. It stays in the invoice list, under **To repay**.
- **"Today", "this month" and "this year"** follow the company's own clock.
- **The server works everything out** in whole öre or cents (INP-4). It uses the same code as the page a figure leads to, so the two can't disagree.

## 4. The dashboard (T53)

The first page after signing in, for every role.

| Part | Shows | Who |
|---|---|---|
| **Waiting for you** | Overdue invoices, with the number and the amount | Owner, Manager |
| | Leave requests they can decide on, with the number only | Owner, Manager |
| | Expenses they can decide on, with the number only (Open question 3) | Owner, Manager |
| **My tasks** | Their own open tasks that are due today or overdue: the overdue ones first, at most 8, and how many there are | Everyone |
| **Today** | Today's appointments that aren't over yet, the next one first: at most 8, and how many there are today | An Employee sees their own. Owners and Managers see everyone's, with names |
| **Income this month** | "So far", without VAT | Owner, Manager |
| **Open invoices** | The number and the amount, incl. VAT | Owner, Manager |

- **"Waiting for you" shows only what there is.** With nothing waiting, it says so in one line.
- **Each number counts what this person can act on.** A Manager can't approve an expense they paid themselves, so it isn't in their number, although the list shows it.
- **No names and no reasons for leave.** Who is off sick is health data, and the dashboard is often open where others can see it.
- **Everything leads somewhere:** a task to its page, a number to the list behind it.
- **Empty parts say what comes next,** such as "No appointments today" with a link to the calendar. A new company sees that instead of a page of zeros.
- **It doesn't go stale.** When someone comes back to the tab after five minutes or more, it loads again. Otherwise a page left open overnight would show yesterday.
- **If it can't load,** the page says so and offers to try again. The menu keeps working.

**Settled while building (T53):**
- **With no open invoices, the page says so in words** and links to all invoices, instead of showing an amount of zero.
- **Open invoices leads to two lists:** those not due yet and the overdue ones. The invoice list keeps the two apart, so each number has a list with exactly as many in it.
- **Everyone's appointments** go to whoever may change everyone's (`calendar:write` for all). That's the Owner and the Managers today, and the rule is the calendar's own.
- **An Owner's own expenses are in their number,** because only an Owner decides on those (SPEC-finance §4).
- **A task says its priority only when it's high or urgent.** Otherwise every line would have a second tag.

## 5. The reports (T54)

One page, `/reports`, for Owners and Managers. The menu already has a place for it. Three parts, one below the other:

**Income over the last 12 months**
- This month ("so far") and the eleven before it, as bars, with the total. A table under it has the same numbers.
- The overview (SPEC-finance §8) shows a calendar year with expenses and profit. This one crosses New Year, so January isn't an empty chart.
- A month in which more was paid back than came in goes below zero.

**The ten customers with the most income this year**
- Name, income without VAT and their share of the year's income, with a thin bar. A name leads to the customer's history.
- Under them: **Other customers**, **Deleted customers** if there are any, and the total. The total is the overview's income for this year.
- **A deleted customer isn't named.** Their invoices stay because the law says so, but a report has no such reason (GDPR Art. 17).

**Open invoices by age** (Open question 2)

| Group | What's in it |
|---|---|
| Not due yet | The due date is today or later |
| 1–30 days late | Counted from the day after the due date |
| 31–60 days late | |
| More than 60 days late | |

- Each group has the number of invoices and the amount, incl. VAT, with a bar. The total is the dashboard's **Open invoices**.
- "Not due yet" leads to the open invoices, the others to the overdue ones.

**Settled while building (T54):**
- **The figure above the chart** is the total. Pointing at a month, or tapping it, shows that month's income there, as in the overview. A link leads to the overview, which has the expenses and the profit too.
- **Two links under the age groups, not four:** those not due yet, and all that are overdue. The invoice list doesn't know the age groups, so a link from "31–60 days late" would lead to more invoices than its number says.
- **A customer who brought in nothing, or got back more than they paid this year, is one of the "Other customers".** So all ten have a bar.
- **A share is a dash when the year's income isn't above zero.** There's nothing to have a share of.
- **The bars start at zero, and the longest belongs to the largest amount in its table.** Income has the income colour of the charts. What's still open is grey, because it isn't income yet.
- **An empty part says so in words:** no income in the last 12 months, nobody has paid this year yet, or no open invoices.
- **The chart's frame is shared with the overview** (`src/client/components/chart/`): the amounts at the side, the months under it, and what pointing does. Each page draws its own marks.

## 6. The customer's history (T55, Open question 4)

The customer's page gets two tabs under the contact details: **Notes**, as today, and **History**. Notes stays the first one, so nobody has to look for it.

**One timeline, the newest first**

| Entry | Its day | Shows | Who |
|---|---|---|---|
| Quote | The day it was sent | Number, where it stands now, total | Owner, Manager |
| Invoice | The day it was issued | Number, where it stands now with the day it was paid, total | Owner, Manager |
| Cancellation | The day it was issued | Number, which invoice it cancels, total | Owner, Manager |
| Appointment | When it started | Title, time, who was there | Everyone |
| Note | When it was written | The beginning of the text, and who wrote it | Everyone |

- **Coming up:** appointments that haven't started stand above the timeline, the next one first. At most 10, and how many more there are.
- **An Employee sees appointments and notes.** The answer from the server has nothing about quotes or invoices, not even that there are any.
- **Drafts aren't in it.** Nothing has happened with them yet. For Owners and Managers, two links lead to the customer's quotes and invoices, drafts included.
- **20 entries at a time,** with **Show older**.
- **On the same day,** quotes and invoices come after appointments and notes, since they have a day but no time.
- **What the app has deleted is gone from here too:** appointments two years after they ended, quotes that came to nothing two years after they ran out, and invoices and accepted quotes when the law no longer asks for them (SPEC-sales §11). The end of the timeline says so.
- **An archived customer's history can still be read.** A deleted customer has no page any more, and so no history.

**Settled while building (T55):**
- **Documents of the same day** stand in the order their drafts were started, the last one first. So a quote, the invoice made from it and its cancellation read in the right order, also when all three have the same day.
- **An appointment moves to the timeline when it starts,** not when it's over.
- **The page mark** says where the last entry shown stands: its day, whether it has a time, the moment and its ID. It has nothing about the customer (LOG-2). A page starts after that place, not after a number of entries, so nothing comes twice or gets lost when a note is added in between.
- **An appointment that's moved to an earlier day in between** can come up again on the next page. The browser shows it once.
- **A note is cut after 200 characters,** at a whole word. The whole note is on the other tab, where its line leads.
- **An invoice says when it was paid** next to **Paid**, and a cancellation says which invoice it cancels. A cancellation has a tag only while money still has to be paid back.
- **The two links say "Quotes, with drafts" and "Invoices, with drafts",** so it's clear why those lists can have more in them.
- **The names of customers in the reports** lead here (§5).
- **No index was needed.** The database already has one on the customer in all four tables. With 10,000 customers, 10,000 invoices, 10,000 quotes, 10,000 notes and 20,000 appointments, and as many in another company, one page takes 10 ms (p95) for most customers and 48 ms for one with 1,000 entries.

## 7. A fast first visit (T53)

The dashboard is the page people open first, and app.md gives it 2.5 s on simulated 4G. **Built like the other pages, it would miss that.** Measured on 2026-12-26 with the website's test profile (150 ms delay, 1.6 Mbit/s, a processor four times slower), signed in, with an empty browser cache, on today's app:

| | First visit | Later visits |
|---|---|---|
| Something shows | 2.5 s | 0.8 s |
| A page's content shows (tasks, monthly overview) | 3.3–3.5 s | 1.4 s |

The app first loads about 215 KB of code, and only then asks for data. So T53 starts with the way the app loads, in its own pull request:

- **The data is asked for at once,** next to the code instead of after it.
- **What the first page doesn't need comes later.** English is always loaded, also for someone who uses another language (22 KB), and so are the code that checks what's typed and received (21 KB) and the code for menus (26 KB). T53 finds out how much of that can wait.
- **The dashboard's own code comes with the app's,** not after it.
- **A test keeps it:** the dashboard's content within 2.5 s on a first visit, without a visible jump, in CI next to the website's. The first load also gets a size limit.
- **The CSP stays as it is.** No inline scripts.

Every page gets faster from this. If the measurements show that 2.5 s can't be reached, the owner hears it with the numbers, and the limit isn't quietly moved.

**It was reached.** On 2026-12-28, measured the same way on the finished dashboard, its figures show after 1.5 to 1.8 s at 390 px in English and 1.6 s at 1440 px in Arabic. How it's done is in SPEC-platform §8.7.

## 8. Data

- **No new table and no new column.** Everything is added up or read each time.
- **Nothing new is stored about anyone,** so exports, deletions and the retention table stay as they are.
- **Each module answers for its own data.** `sales` gives the income, the open invoices and a customer's documents, `calendar` the appointments, and so on, always through the company scope (TEN-1). `insights` puts the answers together and never reads another module's tables itself. SPEC-finance's overview gets its income that way already.
- **The rules for who sees what** are the modules' own, not a second copy.
- **An index is added** if measuring shows that one is needed. That's a migration, and changes no data.

## 9. Routes

| Route | Who | Answers with |
|---|---|---|
| `GET /api/c/:ws/dashboard` | Anyone signed in | §4's parts. One the role may not see is missing from the answer |
| `GET /api/c/:ws/reports` | `finance:read` | §5: sums, and the names and IDs of ten customers |
| `GET /api/c/:ws/customers/:id/history?before=` | `customers:read` | 20 entries, and the first page also has what's coming up. Quotes and invoices only with `sales:read` |

- **One request for the dashboard,** so it's there at once instead of piece by piece.
- **Only a workspace, a customer's ID and a page mark go in.** Everything else is 422 (INP-1).
- **Nothing is cached** by the browser or in between. The general rate limits apply (RATE-1).

## 10. What the approval covers (approved 2026-12-26)

1. **The three pages** as §3 to §6 describe them, with the open questions' answers.
2. **The changed way the app loads** (§7).
3. **Customers ranked by income,** private persons among them. Only Owners and Managers see it, and they can already open every invoice behind it.
4. **No GEN-2 item:** no new data, no new right, no change to sign-in, rate limits, uploads or the CSP.
5. **No new packages and no third-party service.**

## 11. Pages

- **`/c/:ws` (the dashboard):** "Waiting for you" on top, then the day's tasks and appointments, with the two figures beside them on wide screens (from 1360 px) and below them on narrower ones. An Employee has no figures, so their day takes the whole width.
- **`/reports`** and **`/customers/:id/history`.** The history is a page of `insights` that the app shows under the customer's header, so `customers` needs to know nothing about it.
- **The charts** follow DESIGN.md: shape before colour, a table with every number, and one sentence for a screen reader. In Arabic the months run from right to left.
- **Every page** has loading, empty and error states, all four languages, Arabic mirrored with amounts left to right, all five designs in light and dark, and works from 360 px.

## 12. Threat model (GEN-1)

**Where untrusted data enters:** the customer's ID, the page mark, and every name, title and note that people have typed elsewhere and that shows up here.

**What's worth stealing:** what the company earns, who its customers are and what they pay. This module collects in three answers what was spread over eight pages, so one forgotten check would give away more than anywhere else.

| STRIDE | Abuse | Defence | Test |
|---|---|---|---|
| Spoofing | Reading the figures without signing in | Every route needs a session (AUTH-1) | 401 for each |
| Tampering | Sending a role, a user ID or a date to get another answer | Role and person come from the session, the day from the server. Nothing else is accepted | 422, and the answer is the asker's own |
| Repudiation | Nothing is changed here, so there's nothing to deny | Refused attempts are in the security log, as everywhere (LOG-1) | A 403 is there |
| Information disclosure | An Employee reads income or invoices in the dashboard's answer, although the page hides them | The server leaves the parts out | The exact fields of the answer, for each role |
| Information disclosure | An Employee learns from a history that a customer has unpaid invoices | Quotes and invoices need `sales:read`, and nothing hints at them: no number, no gap, no "more" that leads nowhere | The answer for an Employee is the same with and without them |
| Information disclosure | An Employee sees a colleague's tasks or day on the dashboard | Their own only, by their session | Another person's never show up |
| Information disclosure | A Manager sees that someone outside their team asked for leave | The number counts only what they decide | A request from another team isn't in it |
| Information disclosure | The dashboard shows a visitor who is off sick | Leave shows as a number | No name and no type in the answer |
| Information disclosure | Another company's figures or customers | The scoped data layer (TEN-1). A customer of another company is 404 | The tenancy sweep over all three routes, and figures with a second company in the database |
| Information disclosure | A deleted customer's name comes back in a report | Deleted customers are one line without a name | The name is nowhere in the answer |
| Information disclosure | Names or amounts in logs or addresses | LOG-2: addresses have IDs only | The log scan after each route finds none |
| Information disclosure | Script in a customer's name, a title or a note | React escapes text (INP-2) | The INP-2 strings show as typed on all three pages |
| Denial of service | Loading the dashboard again and again to keep the database busy | The general rate limit, short lists, and sums made by the database | 429 above the limit, and the speed tests in §13 |
| Elevation of privilege | Opening `/reports` as an Employee | `finance:read` on the server | 403, and the page says who can open it |

## 13. Tests

- **Unit:** the age groups on each side of every limit; the last 12 months across New Year; shares with a total of zero and below it; putting the timeline's sources in order, with several entries at the same moment; the charts' geometry.
- **API with a real database:**
  - the exact answer of all three routes for each role
  - every sum against figures worked out by hand: a cancelled and repaid invoice, a customer who was deleted, midnight at the company, and the exemption
  - **sums that have to agree:** the dashboard's income with the overview's, the ten customers and the rest with the year's income, and the age groups with the dashboard's open invoices
  - the timeline page by page, with nothing twice and nothing missing, also when something is added in between
  - the tenancy sweep and the log scan
- **Speed:** 10,000 customers, 10,000 invoices and 20,000 appointments, with as many in another company, and one customer with 1,000 entries: every route within 300 ms (p95).
- **First visit:** §7's test.
- **Browser:** an Owner comes in, sees an overdue invoice, opens it and marks it as paid, and the dashboard follows; an Employee sees their day and nothing else; the reports; a customer's history with **Show older**. In English and Arabic at 1440 and 375 px, for a Swedish and a German company, with axe-core.
- **Data:** the demo companies already have paid invoices and expenses from the past year, and tasks and appointments around today. Where a part would be empty, the seed gains what's missing.

## 14. Boundaries

- **Always:** use the same code for a figure as the page it leads to; leave a part out on the server when the role may not see it; say "without VAT" or "incl. VAT" next to an amount.
- **Ask first:** another figure on the dashboard; showing figures to Employees; storing sums instead of adding them up; a library for charts.
- **Never:** change data from here; show who is off or why on the dashboard; name a deleted customer; compare or rank employees.

**Project structure**

```
src/shared/insights/               what the three answers look like, the age groups, the timeline's order
src/server/modules/insights/       dashboard.ts, reports.ts, history.ts, routes.ts
src/server/modules/<module>/       what each module gives: its sums, its part of a customer's history
src/client/modules/insights/       the dashboard, the reports with their charts, the history
```

## 15. Not in V1

- Choosing a period or a year in the reports, and comparing with the year before.
- Moving, hiding or adding parts of the dashboard.
- Reports to print, as a file or by email (app.md §13 has Excel and PDF).
- Goals, forecasts and cash flow.
- A checklist for new companies.
- Reports about employees: hours or finished tasks (app.md §13).
- Filtering or searching a customer's history.
- Tasks and expenses in it. A task only belongs to a customer through its project, and an expense to none.

## 16. Open questions (answered 2026-12-26)

The owner approved the recommendation for each.

1. **When does an invoice count as income?** (§3) Recommended: **when it's paid,** as in the monthly overview, so there's one figure and it matches the money that came in. The alternative is the day it was issued. That shows what was sold, also what nobody has paid yet, but the dashboard and the overview would then show different amounts for the same month.
2. **From which day do open invoices age?** (§5) app.md had three groups (0–30, 31–60 and 60+ days) and didn't say from when. Recommended: **from the due date, with "Not due yet" as a group of its own.** So the first group is money that's on its way, and the others are money to ask for. A German guide to such lists counts the same way ([WHK Controlling](https://www.whk-controlling.de/vorlagen/offene-posten-liste)), and Stripe also keeps "not yet due" apart ([Stripe](https://docs.stripe.com/revenue-recognition/reports/accounts-receivable-aging)). The alternative is from the invoice date with app.md's old three groups, where an invoice with 60 days to pay looks old before it's even due.
3. **Does the dashboard also show expenses that wait for approval?** (§4) app.md named overdue invoices and leave, since expenses had no approval yet when it was written. Recommended: **yes,** because it's the same kind of thing: somebody is waiting for a decision. The alternative is only the bell and the list, as today.
4. **What is one line in the history?** (§6) Recommended: **one line for each quote, invoice, appointment and note, with where it stands now.** The alternative is one line for each event: sent, accepted, issued, paid. That tells more of the story, but a normal sale then fills five lines, and the notes get lost between them.

## 17. Changes to app.md and the other specs (made on approval, 2026-12-26)

- **app.md §4 and §5, insights:** income as the word and its meaning, the four age groups, expenses that wait, one line for each entry in the history. **§13:** what §15 adds.
- **SPEC-customers §10:** the two tabs.
- **SPEC-platform:** how the app loads, and the size limit (in T53).
- **PRODUCT.md and DESIGN.md** stay as they are. T53 and T54 add to DESIGN.md what they settle.
- **`tasks/todo.md`:** T53 gets two parts (the fast start, then the dashboard), and T53 to T55 match this spec.
- **The website** shows `insights` as built once every line in app.md §5 is ticked, which is after T55 (SPEC-website §5).

## 18. Acceptance criteria (app.md §5, insights)

- [x] The dashboard shows what waits, their tasks due today or overdue and today's appointments. Owners and Managers also see the month's income and the open invoices. (T53)
- [x] An Employee sees only their own tasks and appointments, and the server's answer has nothing else. (T53)
- [x] The dashboard shows its content within 2.5 s on a first visit on simulated 4G. (T53)
- [x] The reports show the income of the last 12 months, the ten customers with the most income this year and open invoices by age. (T54)
- [x] The sums agree with the monthly overview and the invoice list. (T53, T54)
- [x] A customer's history shows their quotes, invoices, appointments and notes in one timeline, each only to those who may see it. (T55)
- [x] All three answer within 300 ms (p95) with 10,000 customers, 10,000 invoices and 20,000 appointments. (T53 to T55)
