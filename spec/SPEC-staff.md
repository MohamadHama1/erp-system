# Spec: staff — V1

- **Module:** `staff` (app.md §4). Tasks T34, T35 and T36 in `tasks/todo.md`.
- **Status:** approved by the owner on 2026-12-22 ("Approve both"), with the recommendations for the six open questions. This is the GEN-2 approval for the items in §12: employment data, **sick leave, which is health data**, and a new right for Owners to manage profiles.
- **Builds on:** SPEC-identity (members, roles, the permission matrix), SPEC-company (federal state, field encryption), SPEC-jurisdiction (holidays, minimum leave), SPEC-notifications and SPEC-privacy (export, deletion, retention, the staff notice).

## 1. Objective

Each person's work details in one place, and leave handled from the request to the balance: ask, approve, and see how many days are left, counted the way the country's law counts them.

**What success looks like:** an Employee asks for a week off in 20 seconds and sees what it leaves them. Their manager approves it from the bell. Nobody keeps a spreadsheet, and nobody learns that a colleague is ill.

**User stories:**
- **An Employee:** "I see my days left, ask for leave, and get told when it's decided. When I'm ill, I say so once."
- **A Manager:** "I see my team's requests, whether anyone else is away on those days, and decide."
- **An Owner:** "I set who reports to whom and how many days each person has, and I approve my managers' leave."

## 2. Decisions this spec builds on

- **app.md §5, staff:** the profile's fields and nothing else (DB-5); leave by type, with half days and an optional comment; pending, then approved, rejected or cancelled; who approves whom; working days only.
- **app.md §3:** sick leave reveals health data (GDPR Art. 9). Colleagues see only "absent".
- **The permission matrix:** `staff:read` (Owner all, Manager their team, Employee their own), `leave:request` (everyone, their own) and `leave:approve` (Owner all, Manager their team) are already in the code.
- **DB-3:** health data is encrypted in the app. **GEN-4:** no PHI on Hostinger (§5.4).
- **CLAUDE.md:** every rule that differs between Sweden and Germany goes in `jurisdiction`, with its source.

## 3. The profile (T34)

| Field | Rules | Who changes it |
|---|---|---|
| Name, email | The account's own. Shown here, never copied | The person's account |
| Phone | 5–30 characters: digits, spaces and `+ ( ) - /`. Optional | The person, or an Owner |
| Position | 1–100 characters. Optional | An Owner |
| Start date | A date. Optional | An Owner |
| Leave days a year | Whole or half days, from the legal minimum up to 60. Starts as the country's minimum: 25 in Sweden, 20 in Germany | An Owner |
| Manager | See below | An Owner |

- **Every member has a profile,** with the defaults until someone fills it in. People without an account have none in V1.
- **Who can be whose manager:** an Employee's is any active Manager or Owner. A Manager's is an Owner. An Owner has none. So no two people can end up approving each other.
- **No manager set, or the manager lost that role or was switched off:** the Owners handle that person's requests, and the profile says **Needs a manager**.
- **A Manager's team** is the people whose manager they are. They see those profiles and their own.
- **A new permission,** `staff:manage`, held by Owners only. Employees and Managers change their own phone number and nothing else.
- **As built in T34 (2026-12-22):**
  - **A profile has no row until something is saved.** Until then the defaults stand in, so nobody had to be added to the table when it arrived.
  - **"The minimum" is stored as empty,** so it follows the law and the company's country. A number under the minimum, after the company moves to a country with more, reads as the minimum.
  - **The manager's link counts only while it's allowed.** The roles are read on every request, so someone who was promoted leaves their former manager's list at once. Being switched back on brings a manager's team back, unless an Owner saved someone's profile meanwhile.
  - **A start date** is between 1950 and 2100, which catches a slip such as 0204. A half-typed date is refused, never saved as "no date".
  - **Two people at once:** a save names the version it started from. If someone else saved in between, nothing is overwritten, and the form offers their version.
  - **An Owner's change is in the security log** with the names of the fields, never their values. A person's change of their own phone number isn't logged.

## 4. Asking for leave (T35)

- **A request has** a type (**vacation**, **special**, **unpaid** or **sick**), a first and last day, and an optional comment of up to 300 characters. Sick leave has its own rules (§5).
- **Half days:** the first day can start at midday and the last day can end at midday. A single day can be a morning or an afternoon.
  - Swedish law counts vacation in whole days ([Semesterlag 3 a §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/semesterlag-1977480_sfs-1977-480/)), so a half day there is the company's own arrangement. The form says so.
- **A hint under the comment:** "Your manager and the Owners can read this. Leave out health details."
- **Before sending,** the form shows how many days it costs, what's left afterwards, and which holidays it skipped.
- **Not enough days left is a warning, not a refusal.** Both the person and the approver see "2 days more than are left".
- **A request is refused for:** a last day before the first; no working day in it; days before the person's start date; further ahead than the end of the next leave year; overlapping another pending or approved request of the same person (except sick leave, §5).

**Who decides**

| Who asks | Who decides |
|---|---|
| An Employee | Their manager, or any Owner |
| A Manager | Any Owner |
| An Owner | Nobody. It's approved at once, since there's no one above them |

- **Nobody else can decide their own request.** The server checks this as well as the team.
- **Rejecting** can include a note of up to 300 characters, which the person sees.
- **The approver sees** the balance after approval, and who else on the team is away on those days.

**Cancelling**

| State | The person | The approver |
|---|---|---|
| Pending | Any time | Rejects it instead |
| Approved, not started | Yes | Yes |
| Approved, started or past | No, they ask their approver | Yes |

Owners have no approver, so they can cancel their own leave at any time. A request isn't edited. To change dates, cancel it and send a new one. A cancelled or rejected request stays visible to the person and their approver.

**As built in T35:**
- **The earliest day** is the first day of the oldest leave year the app still keeps (§10), or the person's own first day when that's later. Anything older would be deleted the next night.
- **At least one working day:** leave that falls only on weekends and holidays is refused, sick leave too.
- **Who else is away** means approved leave, of the people the approver decides for: names and dates, never the type. At most 20 are listed, with how many more there are.

**As built in T36:** the form says what the days leave of each leave year they touch, and warns when that's more than there is. The request can still be sent. Whoever opens a request that waits sees the same numbers, so the approver decides with them in view.

## 5. Sick leave (T35)

Sick leave works differently, because of what it is and because nobody approves being ill.

### 5.1 The app never asks what's wrong

- **There's no reason field and no comment** on sick leave. app.md §3 first planned an encrypted "reason"; this spec dropped it.
- **Why:** an employer doesn't need it.
  - **Sweden:** neither the employee's own declaration nor a doctor's certificate has to say what the illness is ([Sjuklönelag (1991:1047) 8 and 9 §§](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-19911047-om-sjuklon_sfs-1991-1047/)). The authority says an employer [normally doesn't need to process diagnoses](https://www.imy.se/verksamhet/dataskydd/dataskydd-pa-olika-omraden/arbetsliv/tillaten-behandling--vilka-krav-galler/kansliga-personuppgifter/).
  - **Germany:** the employee reports that they can't work and for how long ([§ 5 EntgFG](https://www.gesetze-im-internet.de/entgfg/__5.html)).
- What isn't stored can't leak, so this protects people better than encrypting it would (DB-5).

### 5.2 It's reported, not requested

- **Report sick** records the leave straight away, and the approver is told. There's nothing to approve or reject.
- **Dates:** from up to 14 days ago to tomorrow, with an expected last day. The person or their approver can move the last day later, or earlier when they're back.
- **The approver can cancel** a report made by mistake.
- **As built in T35:** sick leave is in whole days, so the form has two dates and nothing else. It says **Recorded**, not "Approved", since nobody decides about an illness.

### 5.3 Ill during vacation

Sick leave may overlap approved vacation, and those days go back to the balance. Both countries' laws say so, on different conditions, which the approver sees with the source:
- **Sweden:** if the employee asks without delay (Semesterlag 15 §).
- **Germany:** for days covered by a doctor's certificate ([§ 9 BUrlG](https://www.gesetze-im-internet.de/burlg/__9.html)). The app doesn't store the certificate. If there isn't one, the approver cancels the report or moves its last day.

### 5.4 Is it allowed on Hostinger?

- **Under GDPR** the fact that someone is off sick is health data, even without a reason: Sweden's authority [names sick leave as an example](https://www.imy.se/verksamhet/dataskydd/dataskydd-pa-olika-omraden/arbetsliv/tillaten-behandling--vilka-krav-galler/kansliga-personuppgifter/). An employer may process it where employment law requires (Art. 9(2)(b); in Sweden [Lag (2018:218) 3 kap. 2 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-2018218-med-kompletterande-bestammelser_sfs-2018-218/), in Germany [§ 26 Abs. 3 BDSG](https://www.gesetze-im-internet.de/bdsg_2018/__26.html)).
- **Under HIPAA** it isn't PHI: the definition excludes "employment records held by a covered entity in its role as employer" ([45 CFR 160.103](https://www.ecfr.gov/current/title-45/section-160.103)). So GEN-4 holds, as long as nobody stores a diagnosis or a certificate. §15 makes that a "never".
- **An impact assessment (DPIA) is part of T35.** Sweden's authority requires one when [two of its nine criteria](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/konsekvensbedomning/nar-ska-en-konsekvensbedomning-genomforas/) are met, and this meets two: sensitive data, about employees. COMPLIANCE.md gets a one-page assessment.

## 6. Who sees what

| | The person | Their manager | Owners | Colleagues |
|---|---|---|---|---|
| Phone, position, start date | yes | yes | yes | no |
| Balance | yes | yes | yes | no |
| Leave dates | yes | yes | yes | approved leave only, from the current week on (from T47, SPEC-calendar §8) |
| Type of leave, comment, decision note | yes | yes | yes | **no: "Absent"** |

**Colleagues see "Absent" for every type of leave, not only for sick leave.** If a holiday said "Vacation" and only illness said "Absent", then "Absent" would mean "ill" to anyone who noticed. The calendar (T47) gets its data from one function that returns dates and "absent", and never the type, so it can't show more by mistake.

## 7. The balance (T36)

**Days left = days for the year + adjustment − vacation approved. Pending requests are shown next to it.**

- **Only vacation uses days.** Special, unpaid and sick leave don't.
- **Working days** are Monday to Friday, minus the company's public holidays from `jurisdiction`. Half days count as half. For example, with the 2026 holidays:

  | Leave | Costs | Because |
  |---|---|---|
  | Sweden, Mon 15 – Fri 26 June | 9 days | Midsummer Eve counts as a day off (Semesterlag 3 a §) |
  | Nordrhein-Westfalen, Mon 1 – Fri 5 June | 4 days | Fronleichnam |
  | Berlin, the same week | 5 days | No holiday there |

- **The leave year** follows the country: 1 April to 31 March in Sweden (Semesterlag 3 §), and the calendar year in Germany ([§ 1 BUrlG](https://www.gesetze-im-internet.de/burlg/__1.html)). Leave across the boundary is split between the two years.
- **The first year** can be shorter, and the app works it out from the start date:
  - **Sweden:** 5 days if the job starts after 31 August in that leave year (Semesterlag 4 §).
  - **Germany:** one twelfth for each full month if the job starts on 1 July or later ([§ 5 BUrlG](https://www.gesetze-im-internet.de/burlg/__5.html); [BAG, 9 AZR 179/15](https://www.bundesarbeitsgericht.de/entscheidung/9-azr-179-15/) on why 1 July itself is too late for the full year). Half a day or more rounds up to a whole one, as the law says. Anything smaller rounds up to a half day, so nobody gets less than the law gives.
- **Carried-over days are entered by an Owner.** Each person has one adjustment per leave year, such as +3 for saved days or +2 for a late start. The page shows what was left last year and the country's rule:
  - **Sweden:** paid days above 20 can be saved for up to five years (Semesterlag 18 §).
  - **Germany:** days carry over only for pressing reasons, and then until 31 March (§ 7 Abs. 3 BUrlG).
- **The app never cancels days by itself.** Whether days may lapse depends on what the employer told the employee, which the app can't know.
- **Part-timers keep the five-day figures.** With 25 days and every Monday to Friday counted, a week off costs five days for everyone, so they get as many weeks as full-timers (Semesterlag 12 a §). A single day off costs them one day too. Counting only a person's own weekdays isn't in V1.
- **It counts days, not pay.** Whether a day is paid is for payroll.
- **One shared function** counts in the form and on the server, in whole half-days (integers), so the two can't disagree. The server's count decides.

**Town-only holidays:** SPEC-jurisdiction's Open question 3 lets a German company switch on days that apply only in some towns. T36 added the switches to the company page, for Bayern, Sachsen and Thüringen only. A German company that hasn't given its federal state gets only the nine national holidays, and the leave page says so.

**As built in T36:**
- **The leave years to choose from** are those the app still keeps leave of (§10), this one and the next: four at most, from the one the job starts in.
- **"Left from last year"** goes by the leave recorded in the app. For a year from before the company used it, an Owner enters what's really left as the adjustment.
- **The adjustment** is up to 60 days either way. Going below zero is shown with a warning, not refused, by an adjustment or by approved leave.
- **Changing someone's leave days a year** changes the past years too, since the app keeps one number and no history of it. An Owner puts a past year right with its adjustment.
- **An adjustment belongs to a leave year by its first day.** After a move to the other country, whose leave year starts on another day, the old ones aren't counted.
- **The rules on the page** also say what the law adds: in Sweden no days can be saved in a year when saved ones are taken, and in Germany days from a shortened first year carry over if the person asks.

## 8. Notifications

| Type | To | Text |
|---|---|---|
| `leave.sent` | The person's manager, or every Owner if there's none | "New leave from Anna Berg" |
| `leave.approved`, `leave.rejected` | The person | "Your leave was approved" |
| `leave.cancelled` | The other side, when approved leave is cancelled | "Leave cancelled: Anna Berg" |

- **`leave.sent` is the same for a request and for a sick report.** The text and the stored row don't say which. The person who may know sees it when they open it.
- **No dates or types in the parameters** (SPEC-notifications §12). The label is resolved each time, with the usual access check.

## 9. Data

**`staff_profiles`** (T34): `id`, `company_id`, `user_id` (unique per company), `phone`, `position`, `start_date`, `leave_half_days` (empty means the legal minimum), `manager_user_id`, `created_at`, `updated_at`.

**`leave_requests`** (T35)

| Column | Notes |
|---|---|
| `id`, `company_id`, `user_id` | A random UUID, the company, whose leave it is |
| `type` | **Encrypted** (DB-3), for every type. Each type is stored as one letter, so the ciphertexts are the same length and don't give it away |
| `first_day`, `first_part`, `last_day`, `last_part` | Dates, and whether they start or end at midday |
| `comment`, `decision_note` | **Encrypted**: people write private things in them |
| `status` | `pending`, `approved`, `rejected`, `cancelled`. A sick report is stored as approved |
| `decided_by`, `decided_at` | Emptied when that person is deleted |
| `delete_on` | §10 |
| `created_at`, `updated_at` | |

**`leave_adjustments`** (T36): `id`, `company_id`, `user_id`, `year_start`, `half_days` (from −120 to 120), `updated_at`. One row per person and year.

- **Encryption is tied to the row,** with the optional part of `FieldContext` that T32 adds (SPEC-customers §8), so one person's sealed type can't be moved to another's leave.
- **What a stolen database would still show:** who was away and when. Someone could guess at illness from leave that was recorded on the day it started and never decided. Encrypting the dates would stop the overlap check and the calendar, so this risk is accepted here and recorded in the assessment.
- **COMPLIANCE.md** gains a row for every column, and "health" gets its first entry.

## 10. Keeping and deleting

- **Leave is deleted two years after the end of the leave year it ended in,** whatever the type. The daily job does it (SPEC-privacy §10).
  - **Why two years:** Swedish claims about vacation end then (Semesterlag 33 §), and it's longer than the twelve months Germany looks back for repeated illness ([§ 3 EntgFG](https://www.gesetze-im-internet.de/entgfg/__3.html)).
  - **Why the same for all:** a shorter period only for sick leave would show which rows are sick leave.
  - **When the company moves to the other country** (SPEC-company §7), the day follows the new country's leave year, both ways (Checkpoint E).
- **Profiles and adjustments** are kept until the person is deleted.
- **Deleting a person** (SPEC-privacy §6) deletes their profile, leave and adjustments. Where they were someone's manager, the link is emptied and that profile says **Needs a manager** (T34). Where they decided a request, it shows "A former member". The page suggests exporting first, in case payroll still needs the days.
- **A person's own export (T34)** has their profile and how many people they're the manager of, not who: that's about those people.
- **Exports** hold the types, comments and notes decrypted. They're Owner-only and need a fresh 2FA code already.
- **The staff notice** (SPEC-privacy §8.2) gains two sections, **your work details** and **your leave**, in Swedish, German and English: what's stored, why, on which legal basis, who sees it and for how long.

## 11. Routes

`:id` is the membership's ID, as on the members page.

| Route | Who | Does |
|---|---|---|
| `GET /api/c/:ws/staff` | `staff:read` | The profiles within reach: all, the team or their own |
| `GET /api/c/:ws/staff/:id` | `staff:read` | One profile with its balance. `?year=` picks a leave year (T36) |
| `PUT /api/c/:ws/staff/:id` | `staff:manage` | Saves a profile |
| `PUT /api/c/:ws/staff/me/phone` | `staff:read` | Saves the person's own phone number |
| `PUT /api/c/:ws/staff/:id/adjustment` | `staff:manage` | Sets the adjustment for one leave year (T36) |
| `GET /api/c/:ws/leave?view=mine\|team&status=&page=` | `leave:request`; `team` needs `leave:approve` | A page of requests |
| `GET /api/c/:ws/leave/:id` | The person, or their approver | One request |
| `POST /api/c/:ws/leave` | `leave:request` | Sends a request, or reports sick |
| `POST /api/c/:ws/leave/:id/decision` | `leave:approve` | Approves or rejects |
| `POST /api/c/:ws/leave/:id/cancel` | The person, or their approver | Cancels (§4) |
| `POST /api/c/:ws/leave/:id/last-day` | The person, or their approver | Moves the last day of sick leave |

- **Out of reach is 404:** a colleague's profile or leave looks the same as one that doesn't exist.
- **Two people at once:** each change names the status it expects, so approving something that was just cancelled is 409. Sending two overlapping requests at once locks the person's row, and the second is refused.
- **As built in T35:**
  - `GET /api/c/:ws/leave/new` (`leave:request`) gives the form what it counts with: the country, the federal state, today's date at the company, the person's first day and who decides.
  - `&person=` on the team's list narrows it to one membership, for that person's page.
  - The lock is on the company's row, as for profiles and deletions (T34), not on the person's. A clash with one's own leave is 409 `LEAVE_OVERLAPS`. A status or last day that has changed is 409 `CHANGED_MEANWHILE`.
  - `decided_by` and `decided_at` hold who changed the leave last: approved, rejected or cancelled it, or moved its last day.
- **As built in T36:**
  - `?year=` is the calendar year the leave year starts in, and this one when it's left out. A year the app doesn't count is 422.
  - The adjustment is sent as `{ year, from, to }` in half days. `from` is what it was: if another Owner has changed it since, it's 409 `CHANGED_MEANWHILE`, and nothing is added twice. The answer is the profile with its new balance.
  - `GET /api/c/:ws/leave/new` also gives the person's balances, the days they were ill and the town-only holidays, so the form counts what's left without asking again. `GET /api/c/:ws/leave/:id` has what a request that waits would leave.
  - The list of people has no balances. An Employee's page asks for their own.
- **No new rate limits.** The general limits apply (RATE-1).
- **LOG-2:** the type, comment and note never reach a log line, an error message or a URL.

## 12. GEN-2 items (approved 2026-12-22)

1. **Employment data:** phone, position, start date, leave days, manager.
2. **Health data:** that a person is on sick leave, and when. The type of leave is encrypted; the dates aren't (§9). Seen by the person, their manager and Owners, and kept as §10 says. No reason, diagnosis or certificate.
3. **`staff:manage`,** a new right for Owners.

## 13. Pages

- **`/staff` for Owners and Managers:** two tabs, **People** and **Leave**, with the number waiting. For Employees it's their own page: days left, their requests, **Ask for leave** and **Report sick**.
- **`/staff/:id`:** the profile, the balance for a leave year as one line of sums ("25 + 3 saved − 9 taken = 19 left"), and that person's leave.
- **`/staff/leave/new`:** the type, the dates with half days, the comment, and the live count. It uses the browser's own date fields, so there's no new dependency.
- **`/staff/leave/:id`:** the request, with approve, reject and cancel for whoever may.
- **Each page** has loading, empty and error states, all four languages, Arabic mirrored, and follows DESIGN.md. Status is shown with text and an icon, never colour alone.
- **As built in T34:** `/staff` is the list of people, and for Employees their own work details. The tabs come with T35, when there's a second one. The form is a page of its own, `/staff/:id/edit`, for Owners only. It offers only the people who can be that person's manager. An own phone number is changed in place, and every profile says who can see it.
- **As built in T35:**
  - **The Leave tab** is a page of its own, `/staff/leave`. What waits for the reader comes first, the soonest on top. Below it is everyone else's leave, or their own, by status. The view, status and page are in the address, so the back button works.
  - **An Employee's leave** is under their work details, and so is anyone's on `/staff/:id`.
  - **The form** counts as the days are chosen, and names each public holiday it leaves out. In Sweden it says that half days of vacation are the company's own arrangement, with the law. For a German company without a federal state, it says that only nationwide holidays are left out.
  - **When leave changed meanwhile,** its page says so and shows how it is now.
- **As built in T36:**
  - **Vacation days** is a card between the work details and the leave: "25 for the year + 3 added − 9 approved = 19 left", with what waits below it and a choice of leave year. Under that are the reason a first year gives less, what the year before left, and the country's rule with its source.
  - **An Owner's "Add or take off days"** opens in place, like the phone number. If another Owner was faster, the form says so, shows their number and keeps what was typed.
  - **Town-only holidays** are checkboxes under the federal state on the company page, and only for a state that has them.

## 14. Threat model (GEN-1)

**What's worth stealing or breaking:** who is ill, private comments, and the power to approve leave or change someone's days.

| STRIDE | Abuse | Defence | Test |
|---|---|---|---|
| Spoofing | Approving leave from another site | The CSRF token on every change (SES-3) | A request without it is 403 |
| Tampering | An Employee changes their own leave days or manager | `staff:manage` on the server; the phone route takes only a phone number | 403, and 422 for an extra field |
| Tampering | An Owner gives someone a manager who may not be one: an Employee, themselves, someone switched off, or a member of another company | `mayManage` on the server, on the two people's roles as they are now; the ID is looked up in the company scope (T34) | 422 for each, and nothing saved |
| Tampering | Leave days below what the law gives, or a company that moves to a country with more | The country's minimum from `jurisdiction`, checked on the server when saving and applied again on every read (T34) | 422 below it; a stored number under the minimum reads as the minimum |
| Tampering | Two Owners edit the same profile, or one edits it while another deletes the person | The save names the version it started from, and takes turns with deletions on the company's row (T34) | 409 for the second save; 404 after the deletion, and no row left |
| Tampering | Script or a formula in the position or the phone number | React escapes text; a `tel:` link is built from digits only; the CSV export defuses formulas (T34) | The text shows as typed, and nothing runs |
| Repudiation | "I never lowered your leave days" | The security log records every change by an Owner: who, whose profile, and which fields, never the values (LOG-1, LOG-2; T34) | One `staff_profile_updated` for each change, without the values |
| Tampering | Asking for leave in someone else's name | The person comes from the session | A body naming a user is 422 |
| Tampering | Swapping two people's encrypted types in the database | The row's ID is part of the encryption | A swapped value fails to decrypt |
| Tampering | Approving a request the moment it's cancelled, or sending two overlapping ones at once | The expected status in the update; a lock on the person | Two at once: one works, the other is 409 |
| Repudiation | "I never approved that" | Who decided and when, from the session | Stored and shown for every decision |
| Information disclosure | A colleague learns that someone is ill | "Absent" for every type; one function without the type for the calendar; 404 on the rest | A colleague's responses contain no type, for each type |
| Information disclosure | The bell, an email subject or a push reveals it | The same `leave.sent` for every type, with no parameters | The stored row is identical in shape for vacation and sick |
| Information disclosure | A stolen backup or database | Type, comment and note encrypted (DB-3); backups encrypted again | The raw row holds ciphertext, the same length for all four types |
| Information disclosure | Health data in logs or error reports | LOG-2; errors name fields, never values | The log scan after a sick report finds nothing |
| Information disclosure | A Manager opens another team's profiles or leave | Reach checked per record (ADM-1) | 404 for another team, and after a person changes manager |
| Information disclosure | Someone who was promoted is still seen by their former manager, who is now their equal | A team is only the people a Manager may manage **now**: the link alone isn't enough (T34) | 404 after the promotion, and the profile says **Needs a manager** |
| Information disclosure | Another company's staff | The scoped data layer (TEN-1) | The tenancy sweep over the new tables and routes |
| Information disclosure | Two "Absent" entries on the same days show that someone fell ill on vacation | `absences.ts` merges a person's overlapping and touching leave into one absence (T35) | Vacation with sick leave inside it gives one absence, and nothing that says "sick" |
| Information disclosure | The page's address, its title or the browser's history says "sick" | **Report sick** opens the same address as **Ask for leave**. The choice goes in the history entry's own state, and one request's title names the person only (T35) | The address and the title are the same for every type |
| Information disclosure | An approver sees who else is away, and why | Only people within the approver's own reach, through `absences.ts`: names and dates, no type (T35) | Another team's absences aren't in the answer, and no type is |
| Tampering | Script or a formula in the comment or the note | React escapes text; the CSV export defuses formulas (T35) | The text shows as typed, and nothing runs |
| Tampering | Two people move the last day of the same sick leave, or move it while it's being cancelled | The change names the last day it started from, and takes turns on the company's row (T35) | 409 for the second one |
| Repudiation | "I never moved your last day", or "I never cancelled that" | The row keeps who changed it last and when; the page shows it (T35) | Shown after a decision, a cancellation and a moved last day |
| Denial of service | A request for 500 years, or thousands of requests | Dates capped at the next leave year; the general limit; pages of 20 | 422 past the cap |
| Elevation of privilege | A Manager approves their own leave, or an Employee's from another team | Never one's own, except an Owner's; reach checked again when deciding | 403 and 404 |
| Elevation of privilege | A former Manager still decides | The role and the team are read on every request | After a demotion, 403 |
| Tampering | A Manager or an Employee changes a balance, their own included | `staff:manage` on the server, which only Owners have (T36) | 403 for both, and nothing saved |
| Tampering | An adjustment that's out of proportion, in parts of a half day, or for a leave year the app doesn't count | Whole half days from −120 to 120, and only the leave years of §4's window (T36) | 422 for each, and nothing saved |
| Tampering | Two Owners set the same adjustment at once, or one sets it while another deletes the person | The save names the number it started from, and takes turns on the company's row (T36) | 409 for the second one; 404 after the deletion, and no row left |
| Tampering | A company adds days off by sending a town-only holiday of another federal state | Only the state's own town-only days are kept, and the count checks it again (T36) | The other state's day isn't stored, and changes no count |
| Repudiation | "I never took days off your balance", or "I never switched that holiday off" | The security log records who, whose and which field, never the number (LOG-1, LOG-2; T36) | One entry for each change, without the number |
| Information disclosure | A balance that goes up shows that someone fell ill on vacation | The balance goes only to those who may see the type of leave (§6), by the same reach (T36) | 404 for a colleague and another team's Manager, and no balance in the list of people |
| Denial of service | Years of leave to count for one page | At most four leave years, read together with an index (T36) | Measured when it was built: under 20 ms (p95) with 40 requests for the person and 12,000 more in the company |

## 15. Boundaries

- **Always:** decrypt a type only for someone in §6; say "Absent" to everyone else; count days on the server; give every country rule its source.
- **Ask first:** any new field about an employee; showing colleagues more; a different retention period; leave types beyond the four.
- **Never:** ask for or store a reason, a diagnosis or a certificate; put the type of leave in a notification, log or URL; cancel someone's days automatically.

## 16. Tests

- **Unit:**
  - the day count, against a hand-checked table for both countries: weekends, holidays, half days, a single half day, a year boundary, sick days inside vacation
  - each country's leave year and first year, including 31 August, 1 September, 30 June and 1 July
  - who may approve whom, for every pair of roles
- **API with a real database:** the matrix for every route and role; the tenancy sweep; every change of state in §4, allowed and refused; two at once; a person changing manager; what a colleague's response contains; the raw row; export, deletion and the retention step against real rows.
- **Browser:** an Employee asks, the Manager approves from the bell, and the balance changes; a rejection with a note; reporting sick and moving the last day; an Owner sets a manager and an adjustment; the town-only holiday switch. In English and Arabic at 1440 and 375 px, with axe-core.
- **Data:** the seed gains fictional profiles, a manager for each Employee, and some leave.

## 17. Project structure

```
src/shared/staff/                the schemas, the day count, the balance, who approves whom
src/shared/jurisdiction/         leave.ts gains the leave year, the first year, and the rules on carrying over and illness;
                                 holidays.ts the town-only days a state has
src/server/db/schema/staff.ts
src/server/modules/staff/        profiles.ts, leave.ts, leave-fields.ts (the encrypted ones), leave-routes.ts, reach.ts (who sees whom),
                                 absences.ts (for the calendar), balances.ts (T36), routes.ts, personal-data.ts, retention.ts
src/server/modules/company/      holiday-settings.ts, the federal state and the town-only days
src/client/modules/staff/        people, one person with their balance, the Leave tab, the leave form, one request
src/client/lib/phone.ts          tel: links, shared with customers (T34)
```

## 18. Not in V1

- Leave entered by a manager on someone's behalf, such as for an employee who phones in ill.
- Counting only the weekdays a part-timer works, or weekend shifts.
- A leave year that differs from the country's.
- Carrying days over automatically.
- Doctors' certificates, and Germany's electronic ones (document storage is deferred in app.md §13).
- Employees without an account, end dates of employment, and more than one manager.
- Time tracking, shift planning and payroll export (app.md §13).

## 19. Open questions

All six were decided on 2026-12-22, with the recommendations.

1. **Sick leave without a reason** (§5.1). Recommended: **don't store one.** app.md first planned an encrypted reason, but neither country's law needs it, and what isn't stored can't leak.
2. **Reporting sick instead of asking** (§5.2). Recommended: **recorded at once,** and the approver is told. app.md first had every type waiting for approval, but a manager can't refuse an illness.
3. **What colleagues see** (§6). Recommended: **"Absent" for every type of leave.** Otherwise the word itself tells them who is ill.
4. **Who edits profiles** (§3). Recommended: **only Owners,** and each person their own phone number. The alternative is that Managers edit their team's profiles too, including leave days.
5. **Carried-over days** (§7). Recommended: **an Owner enters them once a year,** with last year's number and the law's rule next to the field. Automatic rules would need to know what each employee was told.
6. **How long leave is kept** (§10). Recommended: **two years after the leave year,** the same for every type.

## 20. Changes to app.md (made on approval, 2026-12-22)

- **§3:** the sick-leave line: no reason is asked for or stored, and colleagues see "Absent" for every type.
- **§5, staff:** sick leave is recorded at once instead of waiting for approval; an Owner's own leave is approved at once; Owners edit profiles.
- **§5, permission matrix:** employee profiles are changed by Owners only.
- **§13, deferred:** the items in §18 that aren't there yet.
- **tasks/todo.md, T35:** "the sick-leave reason is encrypted" becomes "the type of leave is encrypted, and sick leave has no reason".

## 21. Acceptance criteria (app.md §5, staff)

- [x] Employee profile with name, email, phone, position, start date, annual leave days (defaults to the country minimum) and manager. Nothing else is collected (DB-5). (T34)
- [x] An employee requests leave by type (vacation, special, unpaid), with dates (half days allowed) and an optional comment. The request is pending, then approved, rejected or cancelled. Sick leave is reported with dates only and recorded at once. (T35)
- [x] The manager approves their team's requests, and the Owner approves managers' requests. Both sides get notified. (T35)
- [x] Leave balance counts working days only: weekends and the company's public holidays don't count. (T36)
- [ ] Approved leave shows in the calendar as "Absent", whatever its type. (The data in T35, the calendar in T47 to T49)
