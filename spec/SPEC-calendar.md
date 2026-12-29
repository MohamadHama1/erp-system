# Spec: calendar — V1

- **Module:** `calendar` (app.md §4). Tasks T47 to T49 in `tasks/todo.md`.
- **Status:** approved by the owner on 2026-12-25 ("Approve both"), with the recommendations for the four open questions. This is the approval for the items in §12: the new personal data (GEN-2), colleagues seeing approved leave as "Absent", and the three new kinds of notification. All three tasks are built: T47 (§21), T48 (§22) and T49 (§23).
- **Builds on:** SPEC-identity (members and roles), SPEC-customers (the customer of an appointment), SPEC-staff (who is away), SPEC-jurisdiction (time zone and public holidays), SPEC-company (the federal state), SPEC-notifications (the bell) and SPEC-privacy (export and deletion).

## 1. Objective

The company sees who is where and when. People open their own week, and a Manager plans the team's day with one column per person. Whoever books someone who is busy or away is told before it's saved.

**What success looks like:** a Manager books two people for a customer visit, is warned that one of them is on leave that day, picks someone else, and both find it in their calendar and in the bell.

**User stories:**
- **An Employee:** "I open the calendar on my phone and see my week: when, where and for whom."
- **A Manager:** "I see the whole team's day side by side, and I can't double-book anyone by accident."
- **An Owner in Bayern:** "The calendar shows my federal state's public holidays, so I don't plan visits on them."

## 2. Decisions this spec builds on

- **app.md §5, calendar:** the fields of an appointment, the day, week and staff views, the two warnings, and correct times across clock changes.
- **app.md §6:** the views are our own, unless this spec finds something better that's free (§7).
- **The permission matrix:** everyone sees the whole calendar (`calendar:read`). Owners and Managers change all of it, Employees their own appointments (`calendar:write`). Both are already in the code.
- **SPEC-staff §6:** colleagues see "Absent" for every type of leave. The calendar gets it from one function that never reads the type (T35).
- **app.md §13:** a booking page, email reminders and Google Calendar come later.

## 3. An appointment (T47)

| Field | Rules |
|---|---|
| Title | 1–200 characters |
| From, to | A day and a time each. At least 5 minutes and at most 14 days apart |
| People | 1–20 active members of the company |
| Customer | Optional. One that isn't archived |
| Place | Up to 200 characters. Optional |
| Notes | Up to 2,000 characters of plain text. Optional |

- **It can run past midnight or over several days,** such as a trade fair. Each day then shows its part.
- **How far back and ahead:** from two years ago, the oldest the app keeps (§9), to five years ahead.
- **A hint under the notes:** "Everyone in the company can read this. Leave out health and other private details."
- **It's deleted, not cancelled.** An appointment has no legal meaning, unlike an invoice. The page asks first, and the people on it are told (§9).
- **What it already has can stay when it's saved:** a customer who was archived since, or someone who was switched off.
- **Two people at once:** a save names the version it started from. If someone else saved in between, the answer is 409 `CHANGED_MEANWHILE`, as everywhere in the app.

## 4. Who sees and changes what

| | Owner, Manager | Employee |
|---|---|---|
| See appointments | All | All |
| Add one | For anyone | For themselves alone |
| Change or delete one | All | Those where they're the only person, whoever made them |

- **The rule behind it:** only a Manager or an Owner changes someone else's day. An Employee moves their own visits freely, and asks when a colleague is on it too (Open question 1).
- **Everyone sees names only:** no email, phone or role.
- **Someone switched off** keeps their past appointments and can't be given new ones.

## 5. Times (T47)

- **Stored in UTC, shown and entered in the company's time zone** from `jurisdiction`: Europe/Stockholm or Europe/Berlin. A phone set to another time zone still shows the company's time, and the page then says so.
- **Only the server converts.** The browser sends and gets the clock time at the company, such as `2027-03-28T09:00`. A browser with outdated time zone data can't shift anything.
- **When the clocks change** (next on 28 March and 31 October 2027):

  | Case | What happens |
  |---|---|
  | A time that doesn't exist, such as 02:30 on 28 March | Refused, and the form says that the clocks skip that hour |
  | A time that comes twice, such as 02:30 on 31 October | The first one, still summer time |
  | A night from 22:00 to 06:00 | 7 hours in March, 9 in October. The page says how long it is |
  | An appointment at 09:00 in June, saved in January | Still 09:00 in June |

- **Moving to the other country moves nothing.** Both time zones had the same time in every hour from 2020 to 2039, checked with the time zone data in Node (2026e). A test keeps it that way.
- **No package.** JavaScript's new `Temporal` would do this, but Node 24 doesn't have it, and neither does Safari on iPhones ([caniuse](https://caniuse.com/temporal), read 2026-12-25). `Intl` knows the time zones, so one small tested function is enough.
- **If the law ever ends the clock changes,** future summer or winter appointments would be an hour off, because UTC is what's stored. That would take one database migration, and the freshness check in SPEC-jurisdiction §9 is where someone would notice.

## 6. Warnings (T47)

Saving answers 409 `CONFLICTS` with the reasons when, for anyone on it:
- **they have another appointment at that time.** One that starts when the other ends is fine.
- **they're on approved leave.** Half days go by 12:00 at the company.

The form lists them, such as "Kim Lind has Service visit, 14:00–15:00" or "Kim Lind is absent on 12 January". Then it offers **Save anyway** and **Change the time**.

- **It's a warning, never a refusal.** Sometimes two things at once is right.
- **Leave shows as "absent",** never its type. Pending leave isn't mentioned: it's nobody's business until it's approved.
- **It only warns when the time or the people changed,** so correcting a typo in a known clash doesn't ask again.
- **Two people saving at the same moment** could both miss the warning. The views mark every overlap (§7), so it's still seen.
- **Leave approved after the appointment was made** isn't announced, but the views mark that too.
- **Only this company's people and appointments count** (TEN-1). An account belongs to one company since T23a, so nobody can be busy at two.

## 7. The views

**The address holds the view, the day and the person** (`/calendar?view=week&day=2027-01-12&who=me`), as codes and IDs only, so a shared link works and names stay out of it (LOG-2).

| View | Shows | Task |
|---|---|---|
| **Week** | Seven days, Monday first, with the week number. For me, one colleague or everyone. It's what opens first, with one's own week | T48 |
| **Day** | One day, for me, one colleague or everyone | T48 |
| **Staff** | One day with a column per active person, by name | T49 |

- **The hours** run from 07:00 to 19:00, and stretch when something is earlier or later. They go by the clock, so on the days the clocks change nothing jumps. The exact times are written on every appointment.
- **Appointments at the same time** sit side by side. If they share a person, both are marked **Double-booked**, with an icon and the words, never by colour alone.
- **Today** is marked, with a line at the current time.
- **Public holidays** are in the day's heading, from `jurisdiction` and the company's federal state.
- **More than 500 appointments** in the days asked for: the page asks to pick a person instead of cutting the list off without a word.
- **New appointment** is always a button. With a mouse, clicking an empty slot opens the same form with that time filled in. There's no dragging in V1 (§17).
- **On phones** (below 768 px) Week and Staff are lists, grouped by day and by person. Seven columns on a phone would be unreadable. Day keeps its hours.
- **For screen readers and the keyboard** every day or person is a section with a heading and a list of links in the order of time. Being placed on a grid is only how it looks.
- **In Arabic** the days run from right to left, and times stay left to right.
- **T47 brings the list** at every width, so appointments can be used before the hour grid arrives with T48.

**Why our own views,** checked on 2026-12-25:

| | Licence | Why not |
|---|---|---|
| FullCalendar | The core is MIT. Its [view with a column per person is Premium](https://fullcalendar.io/docs/vertical-resource-view), from [$480](https://fullcalendar.io/premium) | Not free, and that's the view we need most |
| react-big-calendar 1.20.0 | MIT | Free, with a view per person. It brings 16 packages, among them Moment, Luxon and Day.js for the same job, and we'd still rebuild the phone lists, the marks and the absences |
| Event Calendar 5.24.2 | MIT | Free. It's written in Svelte, a second framework next to React |

The hour grid is CSS and one function that places overlapping appointments. It adds no package, needs no change to the CSP, and mirrors for Arabic like every other page.

## 8. Absences (T47, T49)

- **Approved leave shows as "Absent"** for the whole day, the morning or the afternoon: in the staff view as a shaded part of the column, elsewhere as a line in the day's heading. app.md's last open line under `staff` is met with this.
- **Colleagues see absences from the current week on.** For earlier weeks, only people who may open that leave anyway see them: the person, their manager and the Owners. Planning needs the coming days. Being able to look up how often someone was away in the last two years isn't planning (GDPR Art. 5(1)(c)).
- **The server sends only the days asked for,** cut to the week or day on screen, never the leave's own first and last day.
- **The impact assessment** (COMPLIANCE.md §6) is looked at again in T47, as it says itself, because this is when colleagues start to see absences.
- **The staff notice** says it in the section about leave.

## 9. Notifications, export and deletion

**Notifications** (Open question 2)

| Type | To | Text |
|---|---|---|
| `appointment.added` | Whoever is put on one | "Anna put you on an appointment: Service visit" |
| `appointment.changed` | Everyone on it, and whoever made it, when its time or place changes | "Anna changed an appointment: Service visit" |
| `appointment.removed` | The same people when it's deleted, and anyone taken off it | "Anna deleted an appointment on 12 January", or "Anna took you off an appointment on 12 January" |

- **Nobody hears about their own action,** and appointments that are already over tell nobody.
- **The params hold no text.** The title is looked up each time. A deleted appointment has none left, so `appointment.removed` is about the day, and leads to it. Its only param says which of the two sentences it is.
- **Several on one day make one line,** as SPEC-notifications §3 groups them.

**Kept for two years** after they end, then deleted by the nightly job (Open question 4). Planning needs nothing older, and a list of where someone was for years is a record of a person's movements.

**Deleting a customer** deletes the appointments with them (Open question 3). The deletion page says how many.

**Deleting a person** takes them off their appointments. One that was only theirs is deleted. Where they made or changed one, it shows "A former member".

**Exports**
- **A customer's:** the appointments with them: title, times, place and notes, without the names of staff.
- **A person's:** the appointments they're on or made: title, times and place. Not the notes, which can be about someone else.
- **The company's:** everything.

**The staff notice** gains a section, **your appointments:** what's stored, why, that everyone in the company sees it, and for how long.

## 10. Data (T47)

**`appointments`**

| Column | Notes |
|---|---|
| `id`, `company_id` | A random UUID, and the company (TEN-1) |
| `title`, `place`, `notes` | §3 |
| `starts_at`, `ends_at` | UTC |
| `customer_id` | Empty without a customer |
| `created_by`, `updated_by` | Emptied when that person is deleted |
| `created_at`, `updated_at` | |

**`appointment_people`**: `id`, `company_id`, `appointment_id`, `user_id`. Unique per appointment and person.

- **Finding what's on in a week** goes by `starts_at`, from 14 days before the week. That's why an appointment has a longest length: the index then reads three weeks, not two years.
- **Not encrypted:** titles, places and notes are internal, like tasks and customer notes. The hint tells people to leave health and private details out.
- **COMPLIANCE.md** gains a row for every column (DB-6).

## 11. Routes

| Route | Who | Does |
|---|---|---|
| `GET /api/c/:ws/calendar?from=&to=&who=` | `calendar:read` | 1 to 7 days: appointments with who is double-booked or absent, absences and public holidays |
| `GET /api/c/:ws/calendar/people` | `calendar:read` | The people: an ID, a name, whether they're active, and which one the asker is |
| `GET /api/c/:ws/appointments/:id` | `calendar:read` | One appointment, and whether the asker may change it |
| `POST /api/c/:ws/appointments`, `PUT …/:id` | `calendar:write`, §4 | Adds or saves one. With conflicts it's 409 until the body says `despiteConflicts` |
| `DELETE /api/c/:ws/appointments/:id` | `calendar:write`, §4 | Deletes one |

- **Someone else's appointment, changed by an Employee,** is 403, not 404: they can see it, so there's nothing to hide.
- **People are named by their membership's ID,** as on the staff pages.
- **No new rate limits.** The general limits apply (RATE-1).

## 12. What the approval covers (approved 2026-12-25)

1. **New personal data (GEN-2):** who is where, when and with which customer, and free text that can name customers and staff.
2. **Colleagues see each other's approved leave** as "Absent", from the current week on. SPEC-staff §6 announced it.
3. **Three new kinds of notification** (Open question 2).
4. **No new packages, no new third-party service, and no new right.**

## 13. Pages

- **`/calendar`:** the three views, with **Today**, one step back and forward, a date field and **New appointment**.
- **`/calendar/:id`:** the appointment, with its people, its customer and what clashes. **`/calendar/new`** and **`/calendar/:id/edit`** share one form.
- **Every page** has loading, empty and error states, all four languages, Arabic mirrored, and follows DESIGN.md. Leaving a changed form asks first. Titles and notes set their own text direction.

## 14. Threat model (GEN-1)

**Where untrusted data enters:** the text fields, the times, the days and the person in the address, and the IDs of appointments, people and customers.

**What's worth stealing or breaking:** where people are and when, which customers the company visits, who is away, and the plan for the day.

| STRIDE | Abuse | Defence | Test |
|---|---|---|---|
| Spoofing | Moving or deleting an appointment from another site | The CSRF token on every change (SES-3) | A request without it is 403 |
| Spoofing | Making one in someone else's name | Who made it comes from the session | A body naming them is 422 |
| Tampering | An Employee fills a colleague's day, or moves a visit they share | §4's rule on the server, for the appointment as it is and as it would become | 403 for each way, and nothing changed |
| Tampering | An Employee takes over a visit by removing the colleague from it | The same check, on the people it has now | 403 |
| Tampering | A customer or person of another company in the body | Looked up through the company scope (TEN-1) | 422, the same as for an unknown ID |
| Tampering | Two people save the same appointment at once | The version it started from | One works, the other is 409 |
| Tampering | A time in the skipped hour, an end before the start, or 40 years ahead | The server checks and converts every time | 422 for each |
| Repudiation | "I never deleted that visit" | The people on it are told who did. Refusals are `access_denied` in the security log | The notification names them, and the refusal is logged |
| Information disclosure | A colleague learns the type of an absence, or that it's pending | The one function that reads neither (T35), used by the views and the warnings | No answer of any route has a type, for every type and role |
| Information disclosure | A colleague looks up how often someone was away | Absences from the current week on, except for those who may open the leave | Last week's is missing for a colleague and there for their manager |
| Information disclosure | The conflict check is used to find out when someone at another company is busy | The person is looked up through the company scope before anything is compared | Another company's person is 422, with no conflict in the answer |
| Information disclosure | Another company's calendar | The scoped data layer (TEN-1) | The tenancy sweep over the new tables and routes |
| Information disclosure | Titles or places in logs, addresses or error messages | LOG-2; the address holds IDs, codes and days only | The log scan after each change finds no text |
| Information disclosure | Script or a formula in a title, place or notes | React escapes text; links aren't clickable; the CSV export defuses formulas (INP-2) | The INP-2 strings show as typed in every view, in the warning and in the bell |
| Denial of service | Asking for years at once, or thousands of appointments in a week | At most 7 days and 500 appointments an answer | 8 days are 422. A week stays under 300 ms (p95) with 20,000 appointments |
| Denial of service | Moving an appointment back and forth to flood the bell | Repeats are grouped, and the list is capped (SPEC-notifications §3 and §5) | Twenty moves make one line |
| Elevation of privilege | A former Manager still plans the team | The role is read on every request | After a demotion, 403 |

## 15. Tests

- **Unit:** clock time to UTC and back, for both time zones, on ordinary days and on both clock changes of several years; that Stockholm and Berlin agree; the schemas; who may change what, for every pair of roles; overlaps, with touching ends and half days; placing overlapping appointments side by side; an appointment over midnight, cut into days.
- **API with a real database:** the matrix for every route and role; the tenancy sweep; both warnings, separately and together; saving anyway; what colleagues see of leave, for every type and state, this week and last; notifications and who gets them; the two-year deletion; a customer's and a person's export and deletion against the real rows.
- **Speed:** 20,000 appointments of 50 people, with as many in another company: a week for everyone, a week for one person and the staff view within 300 ms (p95).
- **Browser:** a Manager books two people, is warned, saves anyway and sees the mark; an Employee finds the visit on a phone, moves their own, and has no button for a shared one; a day with a clock change; the three views by keyboard. In English and Arabic at 1440 and 375 px, with axe-core.
- **Data:** the seed gains fictional appointments in both demo companies, with one clash and one absence. One customer in each has both a past appointment and one to come, for their history (T55).

## 16. Boundaries

- **Always:** convert times on the server, with the company's time zone; check §4's rule on what an appointment is and what it becomes; get absences from `staff`'s one function.
- **Ask first:** showing colleagues more about an absence; letting anyone outside the company see the calendar; reminders by email.
- **Never:** store or show the type of leave here; count or compare how people spend their time.

**Project structure**

```
src/shared/time-zone.ts            clock time to UTC and back
src/shared/calendar/               the schemas, who may change what, overlaps, days and weeks
src/server/db/schema/calendar.ts
src/server/modules/calendar/       appointments.ts, conflicts.ts, range.ts, routes.ts, personal-data.ts, retention.ts, seed.ts
src/client/modules/calendar/       the views, the list, one appointment, the form
```

## 17. Not in V1

- Repeating appointments, and appointments for a whole day without times.
- Dragging an appointment to another time or person.
- Private appointments, and appointments outside the company's time zone.
- Working hours per person, and suggesting a free time.
- A month view, printing, and searching appointments.
- Rooms, vehicles and other things to book.
- Reminders, a booking page and Google Calendar (app.md §13).
- Telling an approver which appointments are in the way of a leave request.

## 18. Open questions (answered 2026-12-25)

The owner approved the recommendation for each.

1. **What an Employee can change** (§4). Recommended: **appointments where they're the only person.** Nobody's day then changes without a Manager. The alternative is every appointment they're on, which is quicker on the road, but moves colleagues' visits too.
2. **Telling people about their appointments** (§9). Recommended: **yes, in the bell,** when they're put on one, when it moves and when it's gone. Otherwise someone drives to a visit that was cancelled. app.md's list of notifications doesn't have these yet. The alternative is leaving them out, and people check the calendar.
3. **What happens to appointments when their customer is deleted** (§9). Recommended: **they're deleted too.** The place is often the customer's home, and the notes are about them, so an appointment without the link would still say who it was. The alternative is keeping them without the link, as projects do.
4. **How long appointments are kept** (§9). Recommended: **two years after they end,** as for leave. The alternative is keeping them until someone deletes them, which gives a longer customer history (T55) and a longer record of where people were.

## 19. Changes to app.md and the other specs (made on approval, 2026-12-25)

- **app.md §5, calendar:** who changes what, the marks in the views, the three new kinds of notification, and the two years. The notifications are listed there and not under `notifications`: the website calls a module "Being built" while it has an open line, and the bell is built. **Permission matrix:** "own appointments" gets its meaning. **§6:** our own views, decided. **§13:** what §17 adds.
- **SPEC-staff §6:** colleagues see absences from the current week on.
- **SPEC-notifications §3 and §4:** a notification can be about a day.
- **SPEC-privacy §10:** appointments in the retention table.
- **`tasks/todo.md`:** T47 to T49 match this spec.

## 20. Acceptance criteria (app.md §5, calendar)

- [x] Appointments have a title, start and end time, one or more staff, an optional customer, location and notes. (T47)
- [x] Day, week and staff views, built without paid calendar libraries. The staff view shows one column per employee. (T48, T49)
- [x] The app warns when a staff member is double-booked or on approved leave. (T47)
- [x] Times are correct across daylight-saving changes (stored in UTC, shown in the company's time zone). (T47, T48)
- [x] Approved leave shows in the calendar as "Absent", whatever its type (app.md §5, staff). (T49)
- [x] An Employee changes only appointments where they're the only person. (T47)
- [x] The views answer within 300 ms (p95) with 20,000 appointments. (T48, T49)

## 21. As built in T47 (2026-12-25)

What the spec left open, or what building it settled:

**The list**
- It's one week, grouped by day, at every width. The address is `/calendar?day=2027-01-12&who=me`. T48 adds `view`.
- A day has its public holidays and who is absent in its heading. An appointment over several days is on each of them, as "From 22:00", "All day" and "Until 06:00".
- When this device shows another time than the company's clock, the page says whose times these are and names the time zone.
- An unknown person in the address is 422. The page says that person isn't there, and offers one's own calendar.

**The warning**
- A changed time asks about everyone on the appointment. The same time asks only about the people who are new.
- The 409 carries the list in `error.details`: at most 20 lines, and how many more there are.
- What a colleague may not see in the calendar isn't in the warning or the marks either: an absence in an earlier week is left out, unless they may open that leave.
- A time that isn't changed isn't checked again, however long ago it is by now. So the notes of an old appointment can still be corrected.

**Notifications**
- Whoever is put on hears only that, and whoever is taken off hears only that. The others hear that it changed, if the time or the place did.
- Moving an appointment that's over to a time still to come does tell people.
- Several gone on one day read "Appointments on 12 January are off your calendar", since they can be of both kinds.
- Deleting a customer deletes their appointments without a word in the bell. The deletion page says how many.

**People**
- Someone whose account is switched off stays on what they had, marked, and can't be put on anything new. They aren't listed as absent in everyone's calendar, but still are in their own.
- Refusals by §4's rule are in the security log with the reason `appointment-not-theirs`.

**Checked:** every hour of the months the clocks change in, from 2026 to 2035, to UTC and back in both time zones; the same clock in Stockholm and Berlin from 2020 to 2039; every route in the tenancy sweep; axe-core on every page in English and Arabic at 375 and 1440 px; and the script strings of INP-2 in the week, the page, the form, the warning and the bell.

## 22. As built in T48 (2026-12-25)

What the spec left open, or what building it settled:

**The address**
- A week needs no `view`, so every link from before T48 still opens the same week. A day is `?view=day&day=2027-01-12&who=all`.
- Switching between Day and Week keeps the day and whose calendar it is. Previous, Next and Today go by the view.
- A new appointment from an empty slot is `/calendar/new?day=2027-01-12&time=09:30`. A time that isn't one is ignored.

**The hours**
- The hours are whole hours, the same for all seven days of a week. An appointment that goes on past midnight stretches them by an hour around its start or its end, not to the whole night. It runs to the edge of the grid with a dashed border, and says "From 22:00" or "Until 06:00".
- What takes the whole day is above the hours, under the day's heading.
- Anything shorter than half an hour is drawn as half an hour, so it can be read and pressed. Its real times are written on it.

**Appointments at the same time**
- A week shows two side by side, or three from a window of 1600 px. The others are counted, as "+5", and the count opens that day, which shows them all. If one of them is double-booked or has someone absent, the count has the same icons and colour.
- A crowded day scrolls sideways inside its own box, with the hours staying in sight.
- What doesn't fit on an appointment is left out line by line, never cut in half. It stays readable for a screen reader and in the tooltip. The times always show. The marks always show as icons, the words where there's room, and the words are under the grid as well.

**Clicking an empty slot**
- It means the half hour under the mouse, which shows before the click. The form starts there and ends an hour later.
- Only a mouse does it. On a touch screen a tap can be the start of scrolling, so there it's the button.

**Widths**
- The grid is there from 768 px. Between 768 and 1199 px the columns are narrower, and a short appointment has its title under its times.
- The days' headings stay in sight on the way down the hours.
- In Arabic a Latin title that's too long is cut at its own end, so its beginning stays.

**The current time** is a line at the company's clock, wherever the device is. It moves by itself, and only shows while it's within the hours of the grid.

**Speed:** a week for everyone, a week for one person, a day and a week over the limit were each measured with 20,000 appointments of 50 people and as many in another company. The answers are compared with what was made, double-bookings included. Nothing on the server had to change.

## 23. As built in T49 (2026-12-25)

What the spec left open, or what building it settled:

**The address**
- `?view=staff&day=2027-01-12`. The staff view is always everyone's, so the filter isn't there. If the address has a `who`, it stays for the way back to a day or a week.
- A new appointment from someone's column also has the person, by their membership's ID: `/calendar/new?day=…&time=09:30&person=…`. Someone who can't be chosen is ignored, and an Employee's is always their own.

**The columns**
- Everyone who's active has one, by name, also with nothing booked.
- Someone who was switched off has one on the days they still have something, marked **Switched off**. Otherwise a Manager wouldn't see that those appointments need someone else.
- An appointment with several people is in each of their columns. A column names who else is there ("With Layla Haddad") and marks only its own person, so it's clear who is double-booked.
- Two at the same time sit side by side, or three from a window of 1600 px, as in a week. "+2" opens that person's day, which shows them all.

**Absences**
- The shaded part is the whole column, or the half before or after 12:00, where leave is split. The words are under the name: "Absent", "Absent (morning)" or "Absent (afternoon)". So it's never said by the shading alone.
- Who sees which absences is decided on the server, as in every view (§8).

**The day** itself is above the columns: that it's today, and its public holidays.

**An empty half hour** can be clicked in everyone's column by an Owner or a Manager, and by an Employee in their own. Nobody books someone who was switched off.

**Widths**
- A column is at least 10rem wide. When they don't all fit, the grid scrolls in its own box, with the names at its top and the hours at its side always in sight. The keyboard can scroll it too.
- Below 768 px it's a list grouped by person.

**Speed:** the page asks for the day and for who has a column at the same time. Both together are measured in the speed test, with 20,000 appointments of 50 people. Nothing on the server had to change.
