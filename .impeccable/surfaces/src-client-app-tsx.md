---
version: 1
slug: "src-client-app-tsx"
primary_target: "src/client/App.tsx"
related_targets: ["src/client/styles/tokens.css","src/client/components/layout"]
---

# App shell and dashboard

- **Scope:** the app shell (sidebar or rail, top bar, content frame) and the dashboard home. Every module's screens inherit it.
- **Mode:** Operate. Staff keep it open for hours, so scanning, consistency and speed come first.
- **Audience and job:** the Owner, Managers and Employees of a small Swedish or German business see what needs attention today and act on it. Portfolio visitors judge the craft.
- **Content:** fictional demo data only (Nordvik & Lund Konsult AB, SEK). No invented customers, testimonials or usage figures presented as real.
- **Constraints:** strict CSP (no inline styles or scripts, self-hosted fonts), WCAG 2.2 AA in all ten design and theme combinations, EN/SV/DE/AR with full RTL, 360 px to wide desktop, Tailwind CSS 4 and shadcn/ui.
- **Approved preview:** `.impeccable/mocks/designs/index.html`. The owner approved all five designs on 29 November 2026.
- **Unresolved:** the system default design (Soft for now, until the Owner picks a company default); the chart library, chosen in T53.

## Direction contract

THESIS: One product, five interchangeable takes on the mainstream SaaS dashboard, each built to its reference's craft level. Every screen is built once and renders correctly in all five designs, light and dark, LTR and RTL; no screen works in only one design.

OWN-WORLD: Soft: frosted grey with a violet and amber wash, lime active pill, pastel figure tiles, 24 px corners, Readex Pro. Classic: white and blue, solid round icon badges, sparklines, status bar, Inter. Violet: purple with orange, compact, square tinted chips, area chart, Manrope. Workspace: icon rail, module tabs, coloured markers and figures, Noto Sans. Sky: sky fills with navy text, grouped navigation, breadcrumb, trend pills, Albert Sans.

STORY: The user sees today's figures and what is overdue or waiting, and acts in one click (send a reminder, review leave). Signature interaction: switching design from the header re-skins the whole app with a 150 ms colour fade (none under reduced motion), and the choice is remembered.

FIRST VIEWPORT: Navigation at the inline start; top bar with greeting or title, tools and account; four figure tiles; revenue and expenses chart (two thirds) beside invoice status; tasks due today beside needs attention; recent invoices. Primary actions sit on the attention rows and New invoice.

FORM: five reference dashboards pinned by the owner (`.impeccable/references/`); seed: none (pinned) — "i want 2 like the images attached … not 2 but all 5".

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
