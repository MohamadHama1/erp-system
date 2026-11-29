# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary users:** the staff of a small business in Sweden or Germany, in three roles.
  - **Owner:** sets the company up, watches money in and out, approves.
  - **Manager:** plans the team's work, writes quotes and invoices, approves leave.
  - **Employee:** works their tasks and appointments, submits expenses, asks for time off, often from a phone.
- **Demo company:** a fictional **consulting / agency** firm, with projects, clients, hourly and fixed-price work, and invoices to business clients. Most work happens at a desk, and employees also use their phones.
- **Second audience (equal weight):** people evaluating the live demo, because this is the owner's portfolio project.
  - **Hiring managers and tech leads:** they judge whether it's a real, shippable product built with care.
  - **Small-business owners:** they judge whether they could trust it and run their week in it.

## Product Purpose

One place where a small business runs its week:
- tasks and projects
- customers (CRM)
- quotes that turn into legally correct invoice PDFs
- payment status
- expenses with receipt photos and profit per month
- a calendar with staff views
- employee profiles and leave approval
- a dashboard of what needs attention today

Success: someone can run a normal week for a Swedish or a German company in any of the four interface languages, on a phone or a laptop. The full V1 scope and acceptance criteria are in [app.md](app.md).

## Positioning

- **Country-correct business rules for both Sweden and Germany in one app**, switchable per company: VAT rates, small-business exemptions, required invoice fields, locked invoices with cancellation invoices, and public holidays.
- **Four first-class interface languages:** English, Swedish, German and Arabic, with the whole layout mirrored right to left.
- **Built and documented to production security standards:** 45 binding security rules, each with a test, mapped to GDPR, ISO 27001 and SOC 2 (`security_Rules.md`, `COMPLIANCE.md`).

## Operating Context

- **Daily, for hours:** staff keep it open during the working day. Desk work (projects, invoicing, CRM) runs on laptops. Employees check tasks, appointments and leave, and photograph receipts, on phones.
- **Documents:** quotes and invoices go to clients as PDFs (in English, Swedish or German). The bookkeeping rules are Sweden's Bokföringslagen and Germany's GoBD.
- **Money:** shown in SEK or EUR, depending on the company's country. Dates and numbers follow the user's language, and Arabic uses Western digits.
- **Hosting:** Hostinger shared hosting (Node.js), on a public demo with fictional data only.

## Capabilities and Constraints

- **Modules (V1):**
  - platform
  - jurisdiction (SE/DE rules)
  - identity (login with two-factor for every role)
  - privacy
  - notifications
  - company
  - customers
  - staff
  - tasks
  - sales
  - calendar
  - finance
  - insights
- **Terminology per country:**
  - Quote: Offert (SV), Angebot (DE)
  - Invoice: Faktura (SV), Rechnung (DE)
  - Cancellation invoice: Kreditfaktura (SV), Stornorechnung (DE)
- **Hard constraints:**
  - A strict Content-Security-Policy: no inline scripts or inline styles, and every font and asset self-hosted.
  - Free, open-source tools and libraries only.
  - Tailwind CSS 4 + shadcn/ui (Radix) on React.
  - It must work from 360 px phones to wide desktops.
- **Deferred:**
  - Arabic invoice PDFs, which need text-shaping support
  - every phase-2 and advanced feature (app.md §13)
- **Undecided:** a logo or brand mark (none exists yet).

## Brand Commitments

- **Name:** ERP System.
- **Voice: formal and precise.** Businesslike, like trustworthy accounting software. Complete, unambiguous sentences, exact numbers and dates, and no slang, jokes or exclamation marks. For example, "The invoice has been sent." and "3 tasks are due today."
- **Look: five switchable designs.** The owner chose these on 29 November 2026 instead of Impeccable's rolled directions. Each is modelled on a polished, mainstream dashboard the owner supplied as a reference: Soft, Classic, Violet, Workspace and Sky, each in light and dark. Convention is the commitment here: build each one to the reference's level of craft, without added quirks. The reference images stay local in `.impeccable/references/` and are never published. No logos, names or images are copied from them.
- **Assets:** no logo or illustrations exist yet. Colours come from the five designs.

## Evidence on Hand

- **No real customers, users, testimonials, usage numbers or press exist.** Never fabricate them.
- All data in the demo is fictional seed data. Real personal data is never used.

## Product Principles

1. **Correct before clever.** Money, VAT, invoice law and dates must be right in both countries. A clear, exact answer beats a clever interaction.
2. **Trust is visible.** Careful data handling, locked invoices and plain error messages are part of what makes the product credible to both audiences.
3. **Every language is first-class.** Swedish, German and right-to-left Arabic get the same care as English, never a translation layered on afterwards.
4. **Calm for all-day use.** People work in it for hours, so scanning, consistency and speed come before decoration.
5. **Craft you can inspect.** The details should hold up to a tech lead's close look as well as a business owner's daily use.

## Accessibility & Inclusion

- **Standard:** WCAG 2.2 AA in both light and dark themes.
- **Input:** full keyboard use, with visible focus and screen-reader labels.
- **Comfort:** `prefers-reduced-motion` is respected, and touch targets stay usable on phones.
- **Direction:** full right-to-left mirroring for Arabic, with left-to-right values (emails, IBANs, invoice numbers) kept readable inside it.
