# Spec: tasks — V1

- **Module:** `tasks` (app.md §4). Tasks T38 to T41 in `tasks/todo.md`.
- **Status:** approved by the owner on 2026-12-23 ("Approve both"), with the recommendations for the four open questions. This is the approval for the items in §12: the new personal data (GEN-2), the right `projects:manage`, and the package `@dnd-kit/core`.
- **Builds on:** SPEC-identity (the permission matrix, the scoped data layer), SPEC-customers (the optional customer, and the rules for notes), SPEC-notifications and SPEC-privacy (export, deletion, the staff notice).

## 1. Objective

Everyone sees what they have to do and by when, and a Manager sees whether a project is on track, without asking around.

**What success looks like:** an Employee opens the app on their phone and sees today's tasks first. They move one to **Done** with two taps. The Manager who gave it to them sees the board change the next time they look.

**User stories:**
- **An Employee:** "I see my tasks, soonest first, and the projects I'm on. I add a comment when something's unclear."
- **A Manager:** "I set up a project for a customer, put people on it, hand out tasks and see what's late."
- **An Owner:** "I see every project, and who has which task."

## 2. Decisions this spec builds on

- **app.md §5, tasks:** projects with a name, description, optional customer, members and a status (active, done, archived). Tasks with a title, description, optional project, assignee, due date, priority, status and comments. A list with filters, a kanban board with drag and drop and a keyboard alternative, and notifications for assigning and commenting.
- **The permission matrix:** Owners and Managers reach all projects and tasks, and an Employee "own tasks and projects they belong to" (`tasks:read`, `tasks:write`, both already in the code).
- **app.md §6:** dnd-kit for the board.
- **app.md §13:** recurring tasks, attachments, checklists, @mentions, a Gantt view and task templates are deferred.
- **The menu** already has `/tasks` and `/projects` (T10).

## 3. Projects (T38)

| Field | Rules | Required |
|---|---|---|
| Name | 1–100 characters | yes |
| Description | Up to 2,000 characters of plain text | no |
| Customer | One that isn't archived | no |
| Members | Active people in the company, any role | no |
| Status | **Active**, **Done** or **Archived**. Starts active | yes |

- **Owners and Managers** create, change, archive and restore projects, and choose their members (a new permission, `projects:manage`). Employees see the projects they belong to.
- **Done** means the work is finished. Its tasks can still be opened and changed, but nobody can add new ones. If tasks are still open, the page says how many before it changes the status.
- **Archived** is read-only for everyone: the project, its tasks and their comments. It disappears from the list and from every "choose a project" field, and an Owner or Manager can restore it. Its tasks leave the task list too, and show on the project's own page. Archiving asks first when tasks are still open.
- **Taking someone off a project** leaves their open tasks there without an assignee, unless they're an Owner or a Manager. The page says how many tasks that is before saving. Tasks they finished keep their name, so they can still open those, but they can't hand them to anyone else.
- **Deleting a project** works only while it has no tasks. Otherwise it's archived.
- **When its customer is archived,** the project stays linked to them. When the customer is deleted, see §9.

## 4. Tasks (T39)

| Field | Rules | Required |
|---|---|---|
| Title | 1–200 characters | yes |
| Description | Up to 5,000 characters of plain text | no |
| Project | An active project the person can see | no |
| Assignee | See §5. Can be empty: **Unassigned** | no |
| Due date | A date, without a time | no |
| Priority | **Low**, **Normal** (default), **High** or **Urgent** | yes |
| Status | **To do** (default), **In progress** or **Done** | yes |

- **Overdue** means the due date has passed at the company and the task isn't done. It's worked out when the page is shown, never stored.
- **Priority and status** always have text and an icon, never colour alone.
- **Two people at once:** a save names the version it started from. If someone else saved in between, the answer is 409 `CHANGED_MEANWHILE`, and the form offers their version. A change of status names the status it started from, so ticking off a task that was just reopened is a 409 too.
- **The task's page** shows who created it, who changed it last and when. There's no full history in V1 (app.md §13).
- **Deleting** a task removes its comments with it, after a question. The person who created it can, and any Owner or Manager.
- **A hint under both text fields:** "Everyone on the project can read this. Leave out health and other private details." Without a project it says who can read it instead.

## 5. Who sees and changes what

| | Owner, Manager | Employee |
|---|---|---|
| See a task | All | Assigned to them, or in a project they belong to |
| Create a task | Anywhere, for anyone | In their projects, or without a project for themselves |
| Change a task, its status included | All | Every task they can see |
| Assign it to | Anyone who can see it | Someone who can see it. Without a project, only themselves |
| Delete a task | All | Tasks they created and can still see |
| Comment | All | On every task they can see |
| Create and change projects | All | No |

- **An assignee must be able to see the task:** in a project, that's its members and every Owner and Manager. Without a project, it's any active person. The server refuses anyone else (422), so nobody gets a task they can't open.
- **Employees see the names of the people on their projects,** because they work with them. They get names only: no email, phone or role.
- **Someone switched off** keeps their tasks, marked as switched off, and can't be given new ones.
- **What someone can't see is 404,** the same as a task that doesn't exist.
- **What a task already has can stay when it's saved:** its project when that's done by now, and its assignee when they're switched off.
- **Moving a task to another project** keeps its assignee only if they can open it there. Otherwise the form says that nobody has the task now.

## 6. The list (T39)

- **It opens on "My tasks":** the person's own open tasks, the soonest due date first, then by priority. Tasks without a date come last.
- **Filters:** assignee (me, a person, unassigned, anyone), project (one, or none), status (open, or one of the three) and due date (overdue, today, the next 7 days, no date). They work together. Done tasks show the most recently finished first. The next 7 days start today, and a finished task is never overdue.
- **An Employee can look for a colleague** once they've chosen a project, because those are the names they know (§5).
- **The filters are in the address,** as IDs and codes only, so a shared link works, and the list is as it was left when someone comes back from a task. Names and titles never go there (LOG-2).
- **Pages** of 50, with the total. The first page answers within 300 ms (p95) with 10,000 tasks.

## 7. The board (T40)

- **Three columns:** To do, In progress and Done, with the number of tasks in each. It uses the list's filters, without the status. The page opens as a list or a board, and the choice is in the address (`view=board`).
- **Each column** shows its first 50 tasks, in the list's order, with **Show more**. There's no order of one's own within a column in V1 (§17).
- **Three ways to move a card,** all calling the same route:
  1. **Drag it** with the mouse or a finger. On a touch screen, a long press starts it, so scrolling still works.
  2. **With the keyboard:** Space picks the card up, the arrow keys move it, Space drops it and Escape cancels. In Arabic, the arrows follow the mirrored columns. A screen reader hears each step.
  3. **"Move to…"** in the card's menu. WCAG 2.2 asks for a way without dragging, and gives this menu as its example ([2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements), [G219](https://www.w3.org/WAI/WCAG22/Techniques/general/G219)).
- **Letting go** of a card outside the columns, or in its own, changes nothing. Escape does the same, and so does Tab.
- **The card moves at once,** and goes back to its own place with a message if the server refuses. If someone else moved, deleted or archived it first, the board is fetched again.
- **An archived project's board** can only be read: its cards have no menu, and can't be picked up.
- **On a phone** (below 768 px), one column shows at a time, with the three as tabs above it. Cards move through their menu, and a message says where one went. The address has the open tab as its `status`, which on a board filters nothing.
- **Reduced motion:** cards jump to their place instead of gliding.

**The library: `@dnd-kit/core` 6.3.1** (MIT, no install scripts, two small packages besides `tslib`). app.md chose dnd-kit, and today there are two of them, checked on 2026-12-23:

| | `@dnd-kit/core` 6.3.1 | `@dnd-kit/react` 0.5.4 |
|---|---|---|
| Last release | 2024-12-05 | 2026-12-12 |
| Downloads a week | 47 million | 3 million |
| Our CSP (`style-src 'self'`) | Adds no style tags | Adds a `<style>` tag to the page, which the CSP blocks |
| Ready | Finished, no longer growing | Still 0.x, so its interface can change |

- The first one fits, because the CSP doesn't change for a library (HDR-2). It hasn't had a release for two years, so the board keeps it behind one component, and the menu works without it.
- It loads with the board only, so the list stays light.

## 8. Comments (T41)

The rules are those of customer notes (SPEC-customers §6), so people learn them once:
- **A comment** is 1–2,000 characters of plain text, with its author and time. Oldest first, like a conversation, with the 20 newest shown and **Show earlier**.
- **Authors change and delete their own.** A changed comment says "edited" and when. Owners and Managers can delete anyone's, but not rewrite it.
- **Links aren't clickable,** a text that's too long is said and never cut off, and leaving with a half-written comment asks first.
- **In an archived project** comments can only be read.

## 9. Notifications, export and deletion

**Notifications**

| Type | To | Text |
|---|---|---|
| `task.assigned` | The new assignee | "Anna gave you a task: Fix the boiler" |
| `task.commented` | The assignee and the person who created the task, if they can still see it | "Anna commented on Fix the boiler". From the second on: "New comments on Fix the boiler, the latest from Anna" |

- **Nobody hears about their own action,** and ten comments make one line (SPEC-notifications §3).
- **When it's sent:** when a task gets a new assignee, by creating it or by saving a change. Not when anything else about it changes.
- **The params are empty.** The title is looked up each time, with the access check of §5, so someone taken off a project sees "no longer available" without the title.

**Deleting a customer**
- The projects linked to them stay, without the link. Names, descriptions and comments are text the company wrote, so the app can't tell what's about the customer. The deletion page lists the projects (the first 50 by name, and how many more there are), so the Owner can open and clean them first.

**Deleting a person**
- Their project memberships are deleted. Their tasks become unassigned, open or done. Where they created or changed a task, or wrote a comment, it shows "A former member".

**Exports**
- **A customer's:** the projects linked to them, with their tasks and comments, without the names of staff.
- **A person's:** the projects they belong to, the tasks assigned to them, created by them or last changed by them (title, status and dates), and when they commented. Not the comments' text, which can be about someone else.
- **The company's:** everything.

**The staff notice** gains a section, **your tasks and comments:** what's stored, why, who sees it and for how long. It says that the app makes no statistics about people from it.

## 10. Data

**`projects`** (T38): `id`, `company_id`, `name`, `description`, `customer_id` (emptied when the customer is deleted), `status`, `created_by`, `created_at`, `updated_at`.

**`project_members`** (T38): `id`, `company_id`, `project_id`, `user_id`. Unique per project and person.

**`tasks`** (T39)

| Column | Notes |
|---|---|
| `id`, `company_id` | A random UUID, and the company (TEN-1) |
| `project_id` | Empty without a project |
| `title`, `description` | §4 |
| `assignee_user_id` | Empty when unassigned |
| `due_on` | A date |
| `priority`, `status` | Fixed lists |
| `done_at` | When it was last set to done. Emptied when it's reopened |
| `created_by`, `updated_by` | Emptied when that person is deleted |
| `created_at`, `updated_at` | |

**`task_comments`** (T41): `id`, `company_id`, `task_id`, `author_user_id` (emptied when the author is deleted), `body`, `created_at`, `edited_at`.

- **Not encrypted:** titles, descriptions and comments are internal, like customer notes. DB-3 asks for encryption of health data and ID numbers, which the hint tells people to leave out.
- **Kept** until someone deletes them, or the company is deleted. There's no automatic deletion in V1.
- **COMPLIANCE.md** gains a row for every column (DB-6).

## 11. Routes

| Route | Who | Does |
|---|---|---|
| `GET /api/c/:ws/projects?status=&language=&page=` | `tasks:read` | The projects within reach, by name in the reader's alphabet, 50 a page. Their open tasks are counted from T39 |
| `GET /api/c/:ws/projects/:id` | `tasks:read` | One project with its members' names and how many tasks it has. For Owners and Managers, also how many open tasks each member would lose |
| `POST /api/c/:ws/projects`, `PUT …/:id` | `projects:manage` | Adds or saves one, with its members |
| `POST /api/c/:ws/projects/:id/status` | `projects:manage` | `{ from, to }`: active, done or archived. A page that's behind gets 409 `CHANGED_MEANWHILE` |
| `DELETE /api/c/:ws/projects/:id` | `projects:manage` | Deletes one without tasks |
| `GET /api/c/:ws/tasks?assignee=&project=&status=&due=&page=` | `tasks:read` | One page. The board asks it once per column |
| `GET /api/c/:ws/tasks/people?project=` | `tasks:write` | The people the asker can assign to: an ID, a name and whether they're active, and which one the asker is. Someone switched off is there to filter by, never to choose |
| `GET /api/c/:ws/tasks/projects` | `tasks:read` | The projects to choose from: within reach and not archived, the active ones first |
| `GET /api/c/:ws/tasks/:id` | `tasks:read` | One task |
| `POST /api/c/:ws/tasks`, `PUT …/:id` | `tasks:write` | Adds or saves one |
| `POST /api/c/:ws/tasks/:id/status` | `tasks:write` | `{ from, to }` (§4) |
| `DELETE /api/c/:ws/tasks/:id` | `tasks:write`, §5 | Deletes it with its comments |
| `GET /api/c/:ws/tasks/:id/comments?before=<cursor>` | `tasks:read` | 20 comments |
| `POST …/comments`, `PUT` and `DELETE …/comments/:commentId` | `tasks:write`, §8 | Adds, changes or deletes one |

- **Changing something in an archived project** is 409 `PROJECT_ARCHIVED`. Adding a task to a project that's done is 409 `PROJECT_DONE`. Deleting a project with tasks is 409 `PROJECT_HAS_TASKS`.
- **People are named by their membership's ID,** as on the staff pages.
- **No new rate limits.** The general limits apply (RATE-1).

## 12. What the approval covers (approved 2026-12-23)

1. **New personal data (GEN-2):** who has which task, when they finished it and what they commented, and free text that can name customers and staff.
2. **A new right, `projects:manage`,** for Owners and Managers.
3. **One new package:** `@dnd-kit/core` 6.3.1, MIT, free (§7). T40 adds its DEP-3 review note.

## 13. Pages

- **`/tasks`:** the list or the board, with the filters above and **New task**. On phones, each task is a card.
- **`/tasks/:id`:** the task, with its status as the main action, and its comments below. **`/tasks/new`** and **`/tasks/:id/edit`** share one form.
- **`/projects`:** the projects with their customer, members and open tasks, one status at a time, with the status in the address. **`/projects/:id`:** the description, the people and its tasks, as a list or a board. **`/projects/new`** and **`/projects/:id/edit`** share one form.
- **Someone without `projects:manage`** sees no buttons for creating or changing projects. The server refuses regardless.
- **Every page** has loading, empty and error states, all four languages, Arabic mirrored, and follows DESIGN.md. Titles and comments set their own text direction.

## 14. Threat model (GEN-1)

**Where untrusted data enters:** every text field, the filters in the address, and the IDs of tasks, projects and people.

**What's worth stealing or breaking:** what a company is working on and for whom, what staff write about customers and each other, and a picture of who works how fast.

| STRIDE | Abuse | Defence | Test |
|---|---|---|---|
| Spoofing | Moving or deleting a task from another site | The CSRF token on every change (SES-3) | A request without it is 403 |
| Spoofing | Creating a task or a comment in someone else's name | The creator and author come from the session | A body naming one is 422 |
| Tampering | An Employee changes a task outside their reach by its ID | Reach checked per record on the server (ADM-1) | 404, and nothing changed |
| Tampering | An Employee puts themselves on a project, or creates one | `projects:manage` on the server | 403, and nothing saved |
| Tampering | Moving a task into a project the person can't see, or giving it to someone who can't open it | Both are looked up within the person's reach, in the same transaction | 422 for each, for every role |
| Tampering | A customer, project or person of another company in the body | Looked up through the company scope (TEN-1) | 422, the same as for an unknown ID |
| Tampering | Two people move or save the same task at once | The version or status it started from | One works, the other is 409 |
| Tampering | Adding a task or a comment while the project is being archived or deleted | The project's row is locked and its status checked in the same transaction | 409 or 404, and no row left behind |
| Repudiation | "I never deleted that comment" | Every refusal is `access_denied` in the security log. Deleting someone else's comment is logged as `task_comment_removed`, without its text | The event is there, without the text |
| Information disclosure | An Employee reads other projects' tasks through the filters, the totals or the board | The reach is part of every query, counts included | A filter for a project out of reach gives nothing, and a total of 0 |
| Information disclosure | An Employee lists the whole company through `tasks/people` | Only the people on that project, and names only | Colleagues outside it aren't in the answer, and no email or role is |
| Information disclosure | Someone taken off a project still reads it: by address, notification or an old comment's ID | The membership is read on every request, and the bell resolves with the same check | 404, and "no longer available" without the title |
| Information disclosure | A comment's ID used under another task | The route checks that the comment belongs to that task | 404 |
| Information disclosure | Titles or comments in logs, addresses or error messages | LOG-2; the address holds IDs and codes only | The log scan after each change finds no text |
| Information disclosure | Another company's tasks | The scoped data layer (TEN-1) | The tenancy sweep over the new tables and routes |
| Information disclosure | Script or a formula in a title, description or comment | React escapes text; links aren't clickable; the CSV export defuses formulas (INP-2) | The INP-2 strings show as typed in every field, on the card and in the bell |
| Denial of service | Thousands of tasks or comments, or a huge text | Lengths capped, pages of 50 and 20, the general limit | Each cap is 422. The list and the board stay under 300 ms (p95) with 10,000 tasks |
| Denial of service | Assigning back and forth to flood someone's bell | Repeats are grouped, and the list is capped (SPEC-notifications §3 and §5) | Twenty assignments of one task make one line |
| Elevation of privilege | A former Manager still changes projects | The role is read on every request | After a demotion, 403 |

## 15. Tests

- **Unit:** the schemas; the reach and who can be assigned, for every pair of roles, in and out of a project; overdue at the company's day, on both sides of midnight; the board's keyboard moves, left-to-right and mirrored.
- **API with a real database:** the matrix for every route and role; the tenancy sweep; each filter and the filters together, with the totals; the order; the conflicts; every rule for done and archived projects; taking someone off a project; notifications and who gets them; a customer's and a person's export and deletion against the real rows.
- **Speed:** 10,000 tasks in 200 projects, with as many in another company: the list, a filter and the board's columns within 300 ms (p95), for an Owner and an Employee.
- **Browser:** a Manager creates a project and hands out a task; the Employee finds it in the bell, moves it by dragging, by keyboard and through the menu, and comments; the list's filters; an archived project. In English and Arabic at 1440 and 375 px, with axe-core.
- **Data:** the seed gains fictional projects and tasks in both demo companies.

## 16. Boundaries

- **Always:** check the reach on the server for every record and count; keep titles and comments out of logs and addresses; offer every drag as a menu choice too.
- **Ask first:** showing Employees more than their projects; a file on a task; any figure about a person's tasks.
- **Never:** rank people or measure how fast they work; clean text for a customer's deletion automatically; loosen the CSP for a library.

**Project structure**

```
src/shared/tasks/                the schemas, statuses, priorities, who can see and be assigned what
src/server/db/schema/tasks.ts
src/server/modules/tasks/        projects.ts, tasks.ts, comments.ts, reach.ts, routes.ts, personal-data.ts, seed.ts
src/client/modules/tasks/        the list, the board, one task, the forms, the comments, the projects
```

## 17. Not in V1

- Recurring tasks, attachments, checklists, @mentions, a Gantt view and templates (app.md §13).
- An order of one's own within a column, and columns of one's own.
- Several assignees on one task, and tasks that depend on each other.
- A history of a task's changes (the full audit log in app.md §13).
- Notifications for a changed due date or status.
- A task's due date in the calendar.
- Searching the text of tasks (global search in app.md §13).

## 18. Open questions

All four were decided on 2026-12-23, with the recommendations.

1. **What Employees can change** (§5). Recommended: **every task they can see,** including due date and assignee, since people on a project work together. The page shows who changed it last. The alternative is that they only move tasks and comment, and a Manager does the rest.
2. **Who creates projects** (§3). Recommended: **Owners and Managers.** A project decides who sees what, so it shouldn't be up to everyone. The alternative is letting Employees create projects of their own.
3. **An order of one's own on the board** (§7). Recommended: **no, sorted by due date and priority.** The most urgent task is then always on top, for everyone. The alternative is dragging cards up and down too, which needs a second package (`@dnd-kit/sortable`) and rules for two people sorting at once.
4. **What happens to projects when their customer is deleted** (§9). Recommended: **they stay without the link,** and the Owner is shown the list first. The alternative is deleting the projects with the customer, which also deletes the staff's work.

## 19. Changes to app.md (made on approval, 2026-12-23)

- **§5, tasks:** the reach of an Employee, who creates projects, and the board's order.
- **§5, permission matrix:** "Projects and tasks" says that Owners and Managers create projects.
- **§6:** dnd-kit is `@dnd-kit/core`.
- **§13, deferred:** the items in §17 that aren't there yet.

## 20. Acceptance criteria (app.md §5, tasks)

- [x] Projects have a name, description, optional customer, members, and a status (active, done or archived). (T38)
- [x] Tasks have a title, description, optional project, assignee, due date, priority (low, normal, high, urgent), status (to do, in progress, done) and comments. (T39, T41)
- [x] The list view filters by assignee, project, status and due date. The kanban board moves tasks between status columns by drag and drop, with a keyboard alternative. (T39, T40)
- [x] Assigning a task or commenting on one sends a notification. (T39, T41)
- [x] An Employee sees and changes only their own tasks and those in their projects, whichever way they ask. (T38 to T41)
- [x] The list and the board answer within 300 ms (p95) with 10,000 tasks. (T39, T40)
