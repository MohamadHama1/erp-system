# Spec: notifications — V1

- **Module:** `notifications` (app.md §4). Task T26 in `tasks/todo.md`.
- **Status:** approved by the owner on 2026-12-20 ("Approve them"), with the recommendations for Open questions 1 and 2. No GEN-2 items: it adds no login flow, no new kind of personal data, no third-party service, and no change to CORS, rate limits or uploads.
- **Built:** T26, on 2026-12-21. The bell, `notify()`, the four routes and identity's "joined" event. The other events come with their modules (§14).
- **Builds on:** SPEC-identity (sessions and their idle limits, memberships, the scoped data layer) and SPEC-platform (the app shell, languages and right-to-left).

## 1. Objective

Tell people in the app when something needs them, or when something they're waiting for has happened. A bell in the header shows how many are unread. Its list opens the related item, and items can be marked as read one at a time or all at once.

**What success looks like:** an Employee whose leave was approved sees it within a minute, opens it from the bell, and the count goes down. Nobody ever sees a notification about something they can't open.

**User stories:**
- **An Employee:** "I see when I'm given a task, when someone comments on mine, and when my leave is decided."
- **A Manager:** "I see leave requests waiting for me, and overdue invoices."
- **Anyone:** "The bell never tells me something I'm not allowed to see, and it doesn't keep me signed in when I've walked away."

## 2. Decisions this spec builds on

- **app.md §5, notifications:** the bell and unread count; the list that opens the related item; marking read one or all; checking every 60 seconds, with no websockets on shared hosting.
- **The events** (app.md §5): task assigned to you, comment on your task, leave request waiting for you, leave approved or rejected, invoice overdue. Each comes from a module built later (`tasks`, `staff`, `sales`), which adds its event when it's built. One more comes from `identity` now: "<name> joined as <role>", to the person who invited them (Open question 1).
- **app.md §13:** email notifications are Phase 2. V1 is in-app only.
- **SES-2:** sessions end after 15 minutes idle (Owners) or 30 (everyone else). Checking for notifications isn't activity (§6).

## 3. How other modules notify

```ts
// Called inside the module's own transaction, so a notification exists only if the action happened.
notify(scope, {                    // the transaction's company scope: the company comes from it (TEN-1)
  recipients: [userId, ...],       // active members of that company
  type: 'task.assigned',           // from the registered list
  subject: { kind: 'task', id },   // what opening it leads to
  actorUserId,                     // who did it, or none for the system (an overdue invoice)
  params: { ... },                 // small and checked by the type's schema: IDs and enums, never free text
}, now);
```

- **Types are registered in code,** one file per module (`src/shared/notifications/types.ts` lists them). Each type has a params schema, an icon, its text in four languages (i18n keys with the params filled in), and the module whose resolver it uses (§4).
- **Nobody is notified of their own action.** The actor is left out of the recipients.
- **Only active members.** A recipient who isn't an active member of that company is skipped.
- **Repeats are grouped.** If the recipient already has an unread notification of the same type about the same subject, it's updated instead: the count goes up, the latest actor and time replace the old ones, and it moves to the top. Ten comments on one task make one line: "New comments on Fix the boiler, the latest from Anna". The count is how many there were, not how many people, so the line never says "and 9 others" (changed in T41).

## 4. Showing them: labels come from the source, every time

A notification stores IDs, not text. When the list is shown, each module's **resolver** turns its subjects into labels and links for the person looking, and checks they may still open them:

```ts
resolve(scope, viewer, subjectIds) → Map<id, { label: string; path: string } | 'gone'>
```

- **If the viewer can no longer open the item** (it was deleted, or their role changed), the line says "This item is no longer available", with no title. The answer carries nothing else about it either: no params and no actor.
- **Names and titles are always current,** so a renamed task shows its new name, and a deleted person shows as "A former member" (SPEC-privacy §6).
- **Nothing personal is copied** into the notification, so deleting a person or a record needs no clean-up here beyond §7.
- **Labels are plain text** (INP-2).
- **A subject doesn't have to be a record** (added 2026-12-25). A deleted appointment has nothing left to look up, so that notification is about its day (SPEC-calendar §9, T47). Expenses waiting for approval are about the person who sent them, so 20 receipts make one line (SPEC-finance §10, T50).

## 5. Data

`notifications`:

| Column | What |
|---|---|
| `id` | Random (TEN-1) |
| `company_id` | The company (TEN-1) |
| `user_id` | The recipient |
| `type` | A registered type |
| `subject_kind`, `subject_id` | What it's about |
| `actor_user_id` | Who did it, or empty |
| `count` | How many times it was grouped (§3) |
| `params` | JSON checked against the type's schema, at most 1 KB |
| `created_at`, `updated_at`, `read_at` | When it arrived, when it was last grouped, when it was read |

- An index on (`company_id`, `user_id`, `read_at`, `updated_at`) keeps the count and the list fast.
- **Kept 90 days** after the last update, read or not, then deleted by the daily retention job (SPEC-privacy §10). T30 brought that job; until then `identity`'s own clean-up ran it.
- **At most 500 per person.** Past that, the oldest read ones go first, so a flood can't grow the table without end.
- **COMPLIANCE.md** gets a row per column: personal (identifiers and activity times), for showing people what needs them.

## 6. Checking every 60 seconds

- **Only while the page is visible.** The browser checks on load, every 60 seconds while the tab is visible (Page Visibility API), at once when it becomes visible again, and after marking anything read. A hidden tab makes no requests.
- **One small request:** `GET …/notifications/count` returns `{ unread }`. It's a single indexed count, sent with `Cache-Control: no-store`.
- **It doesn't keep a session alive.** The route is marked passive: the session guard checks the session but doesn't move its last-seen time. A tab left open still signs out after 15 or 30 idle minutes (SES-2). This is the one thing a poll would otherwise break.
- **On 401,** polling stops and the app's usual signed-out handling takes over.
- **The count is announced** to screen readers only when it goes up ("1 new notification"), in a polite live region, never every minute.

## 7. Routes

| Route | Access | What it does |
|---|---|---|
| `GET /api/c/:ws/notifications/count` | signed in, passive (§6) | `{ unread }` |
| `GET /api/c/:ws/notifications?before=<cursor>` | signed in | The newest 20, resolved (§4), then 20 more per page |
| `POST /api/c/:ws/notifications/:id/read` | signed in | Marks one read. Someone else's, or another company's, is 404 |
| `POST /api/c/:ws/notifications/read-all` | signed in | Marks all of the person's read |

Every route is scoped to the session's own person in its own company. There's no way to ask for anyone else's.

## 8. The bell

- **Where:** in the app header, before the account menu, on every page of the workspace.
- **The button:** a bell icon with the count as a badge ("99+" past 99). Its accessible name says it all: "Notifications, 3 unread".
- **The list opens** as a panel under the bell (a sheet from the bottom on phones). Each line shows the type's icon, the text, how long ago, and a dot while unread. Opening a line marks it read and goes to its item. **Mark all as read** sits at the top. With nothing to show: "No notifications".
- **Keyboard:** the button opens and closes it; arrow keys move between lines; Escape closes and returns focus to the bell.
- **Every language,** with Arabic mirrored. Times are relative ("5 min ago") in the person's language.
- **Motion:** the panel opens with a short fade and slide, and appears at once under reduced motion.

## 9. Threat model (GEN-1)

**Where untrusted data enters:** the `:id` and `before` values, and other modules' `notify` calls (params are checked against each type's schema).

**What's worth stealing or breaking:** what a notification reveals (a task's title, a customer's name, an invoice's amount), and the session's idle limit.

| STRIDE | Abuse | Defence | Test |
|---|---|---|---|
| Spoofing | Marking another person's notification read by its ID | Every query has the session's company and person; anything else is 404 | Another person's ID and another company's ID both get 404 |
| Tampering | A malformed `before` cursor or `:id` | Zod schemas (INP-1) | 422 for each |
| Information disclosure | A title still showing after the item was deleted or the person's access changed | Labels resolved at view time with an access check (§4) | A deleted task and a task moved out of reach both show "no longer available", with no title in the response |
| Information disclosure | A label carrying script | Plain text only (INP-2) | The INP-2 strings show as text |
| Denial of service | Thousands of notifications from a busy or hostile colleague | Grouping (§3), the 500 cap (§5), and the sending modules' own rate limits | The 501st removes the oldest read one; ten comments make one line |
| Elevation of privilege | A tab polling forever keeps a stolen or forgotten session alive | The count route is passive (§6) | A session polled every minute still expires at its idle limit |

## 10. Tests

- **Unit:** the params schemas; grouping; the text in four languages for every type; the cursor; the poll's visibility rules (with fake timers).
- **API, with the real database:**
  - every route with every role, and the tenancy sweep
  - someone else's notification is 404
  - `notify` inside a transaction that rolls back leaves nothing
  - the actor and inactive members are skipped
  - grouping, the cap and the 90-day deletion
  - the passive route doesn't move `last_seen_at`, and an idle session still expires
  - "no longer available" after deletion and after a role change, with no title in the JSON
- **Browser (Playwright):** with `identity`'s "joined" event, an Owner invites someone who joins, and the count appears within one poll, the list opens the item, one and all can be marked read, the keyboard works, in English and Arabic at 1440 and 375 px, with axe-core passing.

## 11. Project structure

```
src/shared/notifications/types.ts       the registered types: params schemas, icons, i18n keys
src/server/modules/notifications/       notify(), the routes, the resolver registry
src/server/db/schema/notifications.ts
src/client/modules/notifications/       the bell, the panel, the polling hook
```

## 12. Boundaries

- **Always:** store IDs, never copied text; resolve labels with an access check; keep the count route passive; scope every query to the session's person.
- **Ask first:** email or push notifications (Phase 2), a new event type beyond app.md's list, or a faster poll.
- **Never:** put free text in params; tell a person about their own action; let polling count as activity.

## 13. Open questions

Both were decided on 2026-12-20, with the recommendations.

1. **Something real for the bell before Phase 5:** all five of app.md's events come from modules built later, so `identity` adds one now: "Oskar Nyberg joined as Employee", sent to the person who invited them. It makes the bell testable end to end in T26. app.md's list now has it.
2. **How long they're kept:** 90 days after the last update, read or not (§5), the same as the security log.

## 14. Acceptance criteria (app.md §5, notifications)

- [x] A bell shows the unread count. The list opens the related item, and items can be marked as read one at a time or all at once.
- [x] Event: someone you invited joined (T26).
- [x] Events: leave waiting for you, leave approved or rejected, and leave cancelled (T35, SPEC-staff §8). None of them says what type of leave it is.
- [x] Events: task assigned to you, comment on a task you have or created (T39 and T41, SPEC-tasks §9).
- [x] Event: invoice overdue (T45, SPEC-sales §6 and §12).
- [x] The app checks for new notifications every 60 seconds. There are no websockets on shared hosting.
- [x] Checking doesn't keep a session alive, and nobody sees a notification about an item they can't open.
