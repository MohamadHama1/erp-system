# ERP System

A full web app (Node.js, with a backend and database) where a small business runs its daily work, following either Swedish or German business rules. It's the owner's personal portfolio project for their CV, hosted on Hostinger at `upright-darksalmon-hummingbird-32.hostingersite.com`.

## Before every step

Read these files before planning, coding, testing or deploying anything:

1. this file
2. [app.md](app.md), at least the sections the step touches
3. [security_Rules.md](security_Rules.md), at least the rules the step touches
4. the latest entries in [chat.md](chat.md)
5. the module spec (`spec/SPEC-<module-id>.md`) and `tasks/todo.md`, once they exist

## Project files

| File | What it's for |
|---|---|
| [app.md](app.md) | The approved app spec: what to build, the module map, the stack, scope and decisions. It's the source of truth for what gets built. |
| [security_Rules.md](security_Rules.md) | Binding security rules. Each one has a "Done when" test. |
| [chat.md](chat.md) | Log of the owner's requests and decisions. Add an entry at the bottom whenever a decision is made or changed. |
| `spec/SPEC-<module-id>.md` | Detailed spec per module, written and approved before that module is built |
| `tasks/plan.md`, `tasks/todo.md` | Task breakdown, from planning-and-task-breakdown |

## How work is done here

Use Addy Osmani's agent-skills in this order:
1. spec-driven-development
2. planning-and-task-breakdown
3. incremental-implementation and test-driven-development
4. code-review-and-quality
5. shipping-and-launch

Use frontend-ui-engineering for UI work, api-and-interface-design for APIs, and security-and-hardening for anything touching auth or data.

- **Gated steps:** the plan and each module spec need the owner's approval before building starts.
- **Scope:** don't build anything that isn't in an approved spec. New ideas go under Deferred in app.md.
- **Tests:** every feature is built with its tests (test-driven-development, REV-2).
- **Security passes:** run the full security test passes on the schedule in app.md §10.
- **Free only:** every tool, library and service must be free and open source, with no paid tier needed. Check the licence before adding a dependency, and ask the owner first.
- **Country rules:** everything specific to Sweden or Germany lives in the `jurisdiction` module, and nowhere else.
- **Data:** fictional demo data only. Never real personal data.
- **Design:** UI design uses Impeccable and Emil Kowalski's skills.

## Security rules are mandatory

- Follow every rule in [security_Rules.md](security_Rules.md) that applies to the change, from the first line of code onwards.
- Before building a feature, write its threat model (GEN-1) and name the rules it touches.
- A feature isn't done until every Done when line for the rules it touches is met.
- Get the owner's approval before any GEN-2 item: login changes, new sensitive data, new third-party services, changes to CORS, rate limits or uploads, or admin rights. Record every approved exception in the file's Exceptions table.
- Never deploy while a Critical rule fails.
- No health records (PHI) on Hostinger (GEN-4).
- Each Hostinger deploy overwrites the site, so confirm with the owner before every deploy.

## Compliance

The goals are GDPR, ISO 27001, SOC 2 and HIPAA. The mapping from rules to controls is in `security_Rules.md`. Record data classification and controls in `COMPLIANCE.md` once the schema exists.
