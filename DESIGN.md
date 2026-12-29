---
name: ERP System
description: Five switchable dashboard designs for a Swedish and German small-business ERP, each in light and dark, left-to-right and right-to-left.
colors:
  ground: "#e7e8ec"
  surface: "#f9f9fb"
  surface-muted: "#eff0f3"
  ink: "#1d1e22"
  ink-muted: "#55585f"
  hairline: "#dcdde3"
  pill-grey: "#dcdde2"
  lime-highlight: "#e6f67a"
  violet-link: "#5a3ec2"
  focus-violet: "#6a4cd6"
  input-stroke: "#7c818b"
  success: "#13733a"
  warning: "#8e5400"
  danger: "#b0241c"
typography:
  headline:
    fontFamily: "Readex Pro Variable, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Readex Pro Variable, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
  body:
    fontFamily: "Readex Pro Variable, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Readex Pro Variable, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
rounded:
  control: "14px"
  nav: "18px"
  card: "24px"
  pill: "999px"
spacing:
  card: "22px"
  gap: "18px"
components:
  nav-item:
    backgroundColor: "{colors.pill-grey}"
    textColor: "{colors.ink}"
    rounded: "{rounded.nav}"
    height: "50px"
    padding: "0 18px"
  nav-item-active:
    backgroundColor: "{colors.lime-highlight}"
    textColor: "{colors.ink}"
    rounded: "{rounded.nav}"
    height: "50px"
  icon-button:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    size: "40px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "{spacing.card}"
  menu-item-highlighted:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.ink}"
---

# Design System: ERP System

## Overview

**Creative North Star: "One Floor Plan, Five Interiors"**

ERP System is one building with five interiors. The floor plan never changes: navigation at the inline start, a top bar with the page title and the tools, and the page below it. Each user picks the interior they want to work in: **Soft**, **Classic**, **Violet**, **Workspace** or **Sky**, each in light and dark. The owner chose the five from reference dashboards of polished, mainstream business software. Convention is the commitment here: each design is built to its reference's level of craft, with no added quirks.

The values in the frontmatter are the default design, Soft in light mode. Every design defines the same semantic tokens with its own values in `src/client/styles/tokens.css`, which is the source of truth; `src/client/styles/designs.ts` lists the designs. The design is chosen with `data-design` on `<html>`, and dark mode adds the `dark` class. Components only ever name semantic tokens, so every screen works in all ten combinations, and in Arabic, mirrored right to left.

The system is calm and dense enough for all-day work. Colour does real jobs (the active page, state, focus, status) and never decorates. The voice of the interface is formal and precise.

**Key Characteristics:**
- One shared token vocabulary (shadcn/ui names plus status, tile, chart and size tokens), five value sets.
- WCAG 2.2 AA in every design and theme, checked by a test over 633 colour pairs.
- Logical properties only, so the whole layout mirrors for Arabic.
- Self-hosted variable fonts, one family per design, with Arabic coverage.
- Native platform pieces where they keep the CSP strict: a `<dialog>` drawer, non-modal Radix menus.

## Colors

Each design pairs a quiet neutral ground with one signature accent that marks the active page and the primary action.

### Primary
- **Lime Highlight** (Soft): the active navigation pill and text selection, always with near-black ink on it. Soft's other accents are pastel tile tints and a violet link colour.
- **Classic Blue** (`#1f5fe5`, Classic): primary buttons and the brand mark; the active page is a pale blue tint (`#eaf1fe`) with blue text.
- **Violet** (`#6a3fe0`, Violet), with **Signal Orange** (`#d35a0e`) as its second chart colour. The active page is a lavender tint (`#f0ebfe`).
- **Workspace Blue** (`#1f63e0`, Workspace): the solid active square in the icon rail, with a white icon.
- **Sky Blue** (`#3aaef0`, Sky): the active navigation fill and primary buttons, always with **Deep Navy** text (`#052539`).

### Neutral
- **Ground**: the page field behind everything. In Soft it carries a faint violet and amber wash; the other designs use a flat cool grey.
- **Surface / Surface Muted**: cards, menus and the drawer; table heads and hover fills.
- **Ink / Ink Muted**: body text and headings; descriptions, labels and axis text.
- **Hairline**: dividers and card borders. **Input Stroke** is darker on purpose: form fields need a 3:1 outline.

### Status
- **Success**, **Warning** and **Danger** each come as a text colour plus a soft background (`--success` / `--success-soft` and so on). Invoices in the Open state use `--status-open`, which is amber in Soft, Classic and Violet and blue in Workspace and Sky.

### Named Rules
**The Shared Vocabulary Rule.** Components name semantic tokens only (`--card`, `--muted-foreground`, `--sidebar-primary`, `bg-card`, `text-muted-foreground`). A hex value or a design name inside a component is a defect.

**The Ten Rooms Rule.** Every colour pair in use meets WCAG 2.2 AA in all ten design and theme combinations: 4.5:1 for text, 3:1 for icons, chart marks, focus rings and input outlines. `tokens.test.ts` is the gate, and a new pair gets a line there before it ships.

**The Navy on Sky Rule.** Text and icons on Sky's bright fills are deep navy, never white. White on that blue fails AA.

## Typography

**Body and Display Font:** one variable family per design, with `system-ui` as the fallback: Readex Pro (Soft), Inter (Classic), Manrope (Violet), Noto Sans (Workspace) and Albert Sans (Sky).
**Arabic:** Readex Pro carries its own Arabic. The other four designs fall back to Noto Sans Arabic, which the browser downloads only when Arabic text is on the page.

**Character:** neutral, legible workhorse sans faces; each design's family sets its tone, from Soft's rounded geometry to Workspace's compact Noto.

### Hierarchy
- **Headline** (600, 18–28px by design, 1.2, -0.015em): the page title in the top bar. Violet sets it at 700.
- **Title** (600, 14–18px by design): card headings.
- **Body** (400, 13–15px by design, 1.5): running text, kept under 65ch in descriptions.
- **Label** (600, 12px): menu group labels, Sky's navigation group labels and the language code.

### Named Rules
**The One Family Rule.** Each design uses its one family for everything. Hierarchy comes from size and weight, never from a second face.

## Layout

The frame is a two-column grid from 1024px up: the sidebar (`--sidebar-width`: 256, 240, 236, 72 and 268px for Soft, Classic, Violet, Workspace and Sky) and the page. Below 1024px the sidebar becomes a drawer opened from the menu button, and below 640px the page title moves under the tools. The page area is padded 16px on phones and 28px from 1024px (24px in Workspace). Nothing scrolls sideways from 360px up, in any design or language.

Spacing follows each design's density: card padding from 16px (Workspace) to 22px (Soft and Sky), and gaps from 14px to 20px.

### Named Rules
**The Logical Edge Rule.** Layout uses inline-start and inline-end only, never left or right, so Arabic mirrors without extra CSS. `tests/client-source.test.ts` fails on any physical utility or property.

## Elevation & Depth

Depth differs by design. Soft lifts its cards with a soft, offset shadow (`0 1px 2px` plus `0 12px 32px -16px`) and has no card borders. Violet uses a small two-step shadow with hairline borders. Classic and Sky are hairline-bordered and nearly flat, and Workspace is flat. In dark mode the shadows deepen or disappear. Menus and the drawer are the only floating layers, and they carry the one strong shadow.

### Shadow Vocabulary
- **Card, Soft** (`0 1px 2px rgb(24 24 32 / 0.04), 0 12px 32px -16px rgb(24 24 32 / 0.16)`): resting cards and Soft's grouped tool pill.
- **Menu** (`0 12px 32px -12px rgb(0 0 0 / 0.28), 0 2px 6px rgb(0 0 0 / 0.06)`): dropdown menus in every design.
- **Drawer** (`0 0 48px rgb(0 0 0 / 0.25)`): the phone navigation drawer, over a 45% dark backdrop.

## Shapes

The corner language goes from round to crisp. Soft is the roundest: 24px cards, 18px navigation pills and 14px controls. Sky uses 16px cards with 10px controls, Classic and Violet use 12px cards with 8px controls, and Workspace uses 10px cards with 6px controls. Status pills are fully round in Soft, Violet and Sky, and squarer in Classic (6px) and Workspace (4px). Icon chips are round badges in Classic and rounded squares elsewhere.

## Components

### Navigation
- **Style:** a vertical list of icon-and-label links with 20px Lucide icons, in two groups: the main pages, then Settings.
- **Default / Hover / Active:** default links sit on `--sidebar-item` (Soft's grey pills; transparent elsewhere). Hover, on pointer devices only, uses `--sidebar-accent`. The active page uses `--sidebar-primary` at weight 600.
- **Per design:** Soft has 50px pills. Workspace collapses to a 72px icon rail with a tooltip per link, and the label stays available to screen readers. Sky shows the group labels and a 4px marker on the active link's outer edge.
- **Mobile:** below 1024px the same navigation sits in a native `<dialog>` drawer that slides in from the reading-start edge in 260ms (`cubic-bezier(0.32, 0.72, 0, 1)`). It closes on Escape, on the backdrop and after navigating.

### Top bar
- **Style:** the page title, then the page description (Sky shows a breadcrumb instead). The tools sit at the inline end: Appearance, Language, and the notification and account placeholders.
- **Per design:** Soft groups the tools in one round pill. Workspace puts the bar on a solid surface with a bottom hairline.

### Icon buttons
- **Shape:** 40px square, `--corner-control` radius, hairline border on the card colour. In Soft's pill they're round and borderless.
- **States:** hover fills with `--accent`. Pressing scales to 0.96 in 100ms. Disabled placeholders use muted ink and say when they arrive.
- **Rule:** every icon-only control has a visible-on-hover label that is also its accessible name.

### Menus
- **Style:** a popover surface with a menu shadow, 12px group labels, and radio items with a check in the link colour. Highlighted items fill with `--accent`.
- **Behaviour:** Radix dropdowns, always non-modal. They open in 160ms (`cubic-bezier(0.23, 1, 0.32, 1)`), scaling from the trigger, and close at once. A closing animation would leave the old menu on the page, and reopening during it breaks the new menu.

### Cards / Containers
- **Corner Style:** `--corner-card` (24, 12, 12, 10 and 16px).
- **Background:** `--card`, with `--card-border` (none in Soft).
- **Shadow Strategy:** see Elevation & Depth.
- **Internal Padding:** `--space-card`.

### Charts
The monthly overview (T51) sets the pattern, and the reports (T54) share its frame. Charts are our own SVG, drawn in real pixels.
- **Shape before colour:** income is a filled bar (`--chart-1`), expenses an outlined bar with a light fill (`--chart-2`), and profit a 2 px line with dots in the card's text colour. `tokens.test.ts` checks that the two bar colours differ enough, also without red or green vision.
- **The figures above the chart are its legend.** Each has the chart's own mark beside its name. Pointing at a month, or tapping it, shows that month's figures there. Nothing floats over the chart.
- **Quiet frame:** hairline grid (`--chart-grid`), a darker zero line, and short round amounts (`--chart-axis`, 12 px). Bars are at most 24 px wide and rounded only at the end that says how much.
- **A table under it has every number,** and for a screen reader the chart is one sentence.
- **In Arabic** the months run from right to left, and the amounts are on the right.
- **Thin bars in a table** (T54) compare its rows: 8 px high, square at zero and rounded at the end, the longest for the largest amount. They're decoration for the numbers beside them, so a screen reader skips them. Totals and "Other customers" have none. Income is `--chart-1`. What isn't income yet is grey (`--chart-axis`).

### Dashboard
The page people start with (T53). It answers "what do I do first", so what waits comes before what's nice to know.
- **Order:** "Waiting for you" across the whole width, then My tasks and Today side by side, then the two figures. From 1360px the figures are a narrow column (17rem) beside the day, and only as tall as they need to be. On phones it's one column in the same order.
- **Rows, not tiles.** What waits is a line with an icon and a link, never a coloured box with a big number. A row fills with `--accent` under the pointer.
- **Two amounts are large** (1.375rem, 600): this month's income and the open invoices. Under each stands which kind of amount it is.
- **Nothing to show is a sentence,** never an empty card, and a link to the page it's about stays. Only the month's income is an amount also when it's zero.

### Reports
Three cards, one below the other (T54): income by month, customers, open invoices by age. Each says under its title what kind of amount it has.
- **The months stand in two halves** of six from 768px, with the total under the last one, and in one column on phones.
- **On a phone a name has a line to itself,** and the bar, the amount and the share share the next one.
- **A customer's whole row is the link,** as in the lists.

### A customer's history
A timeline is a list of rows (T55), without a line or dots down the side.
- **The day, an icon, what it was, and the amount.** From 768px the days stand in a column of their own and the amounts end at one line. On phones the day and the amount share the first line, with the rest below them.
- **The icon says what kind it is,** in `--muted-foreground`, and the title says it too. Only the status has a colour.
- **What's coming up has a card of its own** above the timeline, and it isn't there when nothing is.
- **The whole row is the link,** as in the lists.

### Status bar
Classic only: a hairline-topped strip under the page, showing the demo-data notice and the version.

### Design switching
Choosing a design or theme cross-fades every colour in 150ms. Under `prefers-reduced-motion` all motion is off, including this fade, the drawer slide and the menu scale.

## Do's and Don'ts

### Do:
- **Do** write red text, and the border of a wrong field, in `--danger`. `--destructive` is the red of a button or badge: as text it's too dark to read in dark mode (T32).
- **Do** switch designs with `data-design` on `<html>` and dark mode with the `dark` class; `public/theme-init.js` applies both before the first paint.
- **Do** style with the token utilities (`bg-card`, `text-muted-foreground`, `rounded-card`, `p-card`, `shadow-card`) or the semantic custom properties.
- **Do** add a line to `tokens.test.ts` for every new colour pair, and keep all ten combinations at WCAG 2.2 AA.
- **Do** give every icon-only control a text label through `IconButton`'s `label`.
- **Do** check new screens in all five designs, both themes, and Arabic at 360px and 1440px.

### Don't:
- **Don't** use left or right in layout; use inline-start and inline-end.
- **Don't** add inline `<style>` tags, inline scripts, or libraries that inject them; use non-modal Radix and native elements instead (CSP `style-src 'self'`).
- **Don't** load fonts or assets from another origin; fonts are bundled from Fontsource (CSP `font-src 'self'`).
- **Don't** put white text on Sky's sky-blue fills.
- **Don't** build a screen that only works in one design.
