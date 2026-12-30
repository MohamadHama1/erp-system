# Spec: website — V1

- **Module:** `website` (app.md §4). Tasks T24a–T24c in `tasks/todo.md`, and T24d (the demo company) if it's approved.
- **Status:** approved by the owner on 2026-12-14 ("Approve it"), with the recommendations for Open questions 1–6. This is the GEN-2 approval for the demo company (§9, option B): its AUTH-4 exception, its rate limit and its public route.
- **Design:** reviewed in the browser, not in Figma (§2).
  - The prototype runs at http://127.0.0.1:5180 (`website-prototype` in `.claude/launch.json`).
  - Its source is in `scrollcraft/builds/website/`, which git ignores. It's a design reference: T24b rebuilds it inside the app, with tests.
- **Checked:** 2026-12-14. The prototype's production build runs under the app's own CSP with no violations (§8.1).

## 1. Objective

The public page at `/`, the first thing a visitor sees. Its job is to show what ERP System does, that it's correct for Sweden and Germany, and how it was built, then lead to **Log in**, **Create your company** or **Try the demo**.

**What success looks like:** after a minute of scrolling, a visitor knows what the app does for a company's week, has seen it apply each country's law, and has found the action they came for. The owner's words for the feeling: "that the one who made it knows what he is doing."

**User stories:**
- **A small-business owner:** "I see what it does for my week, in my language and under my country's rules, and I create my company."
- **Someone with an account:** "I find Log in at once, on any screen."
- **A recruiter:** "I see the craft: the 3D world, the real country rules, the security work and the source code."
- **Someone who uses a keyboard or a screen reader, or prefers less motion:** "I get the same content as a calm, ordinary page."

## 2. Decisions this spec builds on

- **tasks/todo.md, T24a:** the sections, the ambition, the bounds (WCAG 2.2 AA, a calm version, 2.5 s on 4G, no layout shift), only real facts, and free libraries only (Motion and three.js qualify, GSAP is out).
- **The owner's choices on 2026-12-14:**
  - **Figma is dropped for T24a** ("Skip Figma this time"). The design is reviewed in the browser prototype instead. T24a's line "designed in Figma through the Figma connector" changed to this on approval.
  - **The rolled Impeccable directions were rejected:** "I do not like any of them, Make something else. maybe use the scrollcraft skills." The direction comes from the scroll-craft skill instead.
  - **The scroll-craft answers:** premium-minimal; one unbroken world; "3D scenes built in code, and free stock photos". The brief, in the owner's words:
    - "going into an office in a skyscraper."
    - "start with the functions/services we provide in the erp system, then everything else , and end with a recommendations to use it."
    - "that the one who made it knows what he is doing."
  - **A demo company:** "Also try a demo company". It adds **Try the demo** beside the other two actions (§9).
- **No stock photos.** The whole world is built in code, so nothing needs downloading or licensing. If you'd still like photos (people at work, for example), that's a change to this spec, and each download is asked for first.
- **Motion isn't needed.** The prototype moves with its own small scroll driver and CSS transitions. Only three.js is added (§11).
- **The brief** is in `scrollcraft/builds/website/BRIEF.md`, with the journey, the feeling curve and the peak.

## 3. The experience

### 3.1 The story

A visitor arrives at the foot of a glass tower at blue hour and rides up its facade to the top floor. They step into a company's office and walk past each part of the app at work, one screen per module. At the window wall, one switch changes the country, and the city outside and every screen inside follow. The walk ends in the corner office, with the reasons to use it and the three actions.

It's one continuous camera path through one world. There are no cuts, no pinned sections and no slides: the page scrolls normally, and the camera follows the scroll.

### 3.2 The stops

| Stop | Where | What it says | What the screen shows |
|---|---|---|---|
| Lobby (the hero) | The street, looking up at the tower | "One place to run a Swedish or German company's week." With **Create your company** and **Try the demo**. | The tower itself |
| The lift (no text) | The ride up the facade | Nothing: the floor counter climbs to 42 | — |
| Dashboard and reports | The office floor | The day at a glance: what's waiting, tasks due, appointments, income, open invoices. And the reports | Today's figures and three things that wait |
| Tasks and projects | | Every task has an owner, a date and a priority | A project board in three columns |
| Customers | | People and companies, with their whole history | The list and one customer's timeline |
| Quotes and invoices | | A quote becomes an invoice the law accepts | An issued, locked invoice, and its required fields with their legal references |
| Expenses | | Every receipt, and what each month earns | A receipt and profit by month |
| Calendar | | Day, week and staff views, with clashes and leave | A staff week with a double-booking warning |
| Staff and leave | | Leave requests, approval, and the legal minimum | A leave request and this year's public holidays |
| **Two countries (the peak)** | The window wall, the city outside | "Two countries. One switch." With the country switch and seven live facts. | The city and its landmark |
| Languages | The floor's signage | Four languages, Arabic mirrored | A sign in all four |
| Security | The glass door to the corner office | Four facts about the security work | A two-factor code pad |
| Your office (the close) | The corner office, the city at dusk | Three reasons, the three actions, and the footnote "Everything in the demo is fictional." (until T24d: "A portfolio project. The companies and people on the screens are fictional.") | The landmark through the glass |

- **Length:** 16.55 screen heights. The peak has the longest stay (2.6 screens), and the lift ride before it is the only silent stretch.
- **Screens:** real HTML in the app's look, each marked "Demo data", with the fictional seed companies (Nordvik & Lund AB, Bergmann Haustechnik GmbH) and their people. The screen you're at is lit; the others dim to standby.

### 3.3 The signature move

The country switch, in the header and at the peak, regrades the whole world in 1.4 seconds:
- the sky, the fog and the colour of the lit windows change (blue hour for Sweden, a warmer dusk for Germany)
- Stockholm City Hall across the water gives way to Berlin's TV tower
- every screen rebuilds with that country's company, people, currency, VAT, invoice fields and holidays
- the facts at the peak change, each one taken from the app's own country rules

Under reduced motion the change is instant.

### 3.4 Navigation

- **The header:** the wordmark (back to the top), the country switch (a radio group), the language (a select), **Log in** and **Create your company**.
  - **On phones and narrow tablets** (up to 832 px, where the full header doesn't fit in German): the wordmark, **Create your company** and a **Menu** button that holds the country, the language and **Log in**. Up to 420 px the name stands without its tile, and below 360 px the tile stands alone. Without script the menu can't open, so the bar keeps its own **Log in**.
  - *Changed after the finish review (2026-12-19), by the owner's choice: phones name the product, and Log in moved into the menu (chat.md).*
- **The lift panel**, on the right (on the left in Arabic):
  - a floor display, and one link per stop
  - only the current stop's name shows, and the rest appear on hover or focus
  - a link moves the camera to that stop and puts the focus on its heading
  - it's a real `nav` of links, so it works with a keyboard and a screen reader
  - it's hidden on phones, where scrolling does the same job
- **Deep links:** `/#invoices` opens at that stop. `?lang=sv|de|ar` and `?country=DE` choose the language and the country. Other values are ignored.
- **The footer:** Privacy, Imprint, Terms and Source code. In the world it appears along the bottom edge at the close. In the calm version it follows the close.

### 3.5 The calm version

**Shown when** the visitor's system asks for reduced motion, the browser has no WebGL2, the browser asks to save data, or the address has `?calm`.

**What it is:** the same content in the same order, as an ordinary page:
- each section's text, with a still picture of its screen beside or below it
- one still frame of the tower behind the hero, drawn once
- no camera, no fades, and an instant country switch

The calm version is the page's default CSS. Script adds the world only when it can run. Without JavaScript, the text, the actions and the footer still work; the facts table and the screens need script (prerendering them is deferred, §12).

### 3.6 Phones and screen sizes

- It works from 360 px wide, with no horizontal scroll.
- On phones the copy sits in the lower part of the screen on a scrim, the screen of the stop sits above it, and the camera's view widens.
- The browser's own scrolling drives everything. Scrolling is never taken over or slowed down.

## 4. Visual design

- **The world:** blue hour; glass and steel outside; a calm, lit office inside. One warm accent, the colour of lit windows.
- **Colours:**

  | Token | Value | Use |
  |---|---|---|
  | `--canvas` | `#0b1222` | The page behind the world |
  | `--ink` | `#eef2f8` | Headings and body text |
  | `--ink-soft` | `#b6c1d4` | Secondary text |
  | `--accent` | `#ffc46b` | The main action, the current stop |
  | `--line` | `rgb(238 242 248 / 0.16)` | Hairlines and outlines |

- **Type:** Manrope Variable for headings and Readex Pro Variable for text. Both are under the SIL Open Font License and already in the repo. Readex Pro covers Arabic too, so the website doesn't load Noto Sans Arabic.
- **Legibility:** text sits on a scrim only where the text is, never on a full-screen dark layer.
- **Copy:** plain sentences, with no em dashes, no section counters, no labels above headings, and no "scroll down" hint.
- **No glow:** shadows have an offset and a blur; there are no coloured halos.

## 5. Truth: where each fact comes from

The website states only what's true of the code (PRODUCT.md: no fabricated proof). There are no customers, testimonials, logos, ratings or user numbers.

| What the page says | Where it comes from | Test |
|---|---|---|
| The seven country facts: VAT rates, currency, the small-business exemption, required invoice fields, public holidays this year, the minimum leave, how long books are kept | The `jurisdiction` module's functions, the same ones the app uses | Each row equals the function's output, for both countries, in all four languages |
| The invoice's totals and required fields, the leave minimum, the holidays on the screens | `calculateTotals`, `invoiceRules.fieldsFor`, the leave rules and `holidays()` (Bayern for Germany) | The screens' numbers equal the functions' output |
| "52 written security rules" | Counted from security_Rules.md's rule headings when the site is built | The count equals the headings in the file |
| Two-factor sign-in for every role with backup codes; Argon2id; sessions end after 15 or 30 idle minutes; each company walled off, with tests | SPEC-identity, built in T18–T24 and approved at Checkpoint C | Listed here, and rechecked at every security pass |
| Four languages, Arabic mirrored | SPEC-platform §8.3, built | — |
| Which modules aren't built yet. All seven are since T55: customers, staff, tasks, sales, calendar, finance, insights | app.md §5 | Each one is marked **Being built** until all its app.md §5 criteria are ticked. A test reads app.md and fails if the website disagrees. |
| The names and companies on the screens | The fictional seed companies | Every screen says "Demo data" |

## 6. Accessibility (WCAG 2.2 AA)

- **Order:** the document order is the story's order. A skip link goes to the close, where the actions are.
- **Headings:** one `h1` (the hero) and one `h2` per stop.
- **Keyboard:**
  - every link and control can be reached, in a sensible order, with a visible focus ring
  - tabbing into a section the camera isn't at moves the camera there, so the focus is never hidden (2.4.11)
- **Target size:** every link and control is at least 24 × 24 px (2.5.8), including the lift links.
- **The 3D stage** is `aria-hidden` and holds nothing focusable. Each screen's meaning is in its section's text. In the calm version, each screen picture is `role="img"` with a short description, such as "An invoice to Solgård Fastigheter AB, issued and locked, with all 10 required fields."
- **Contrast:** at least 4.5:1 for text and 3:1 for large text and controls, measured on the rendered page at the brightest frame behind each line.
- **Language:** `lang` and `dir` on `<html>`. Arabic mirrors the layout; the 3D screens mirror their content. Latin values inside Arabic text (invoice numbers, amounts) are isolated.
- **Motion:** reduced motion gives the calm version. Nothing moves on its own except the 1.4-second regrade the visitor starts. Nothing flashes.
- **Zoom:** at 400 % (320 CSS px) the page reflows with no horizontal scroll (1.4.10).

## 7. Performance

| What | Budget | Measured in T24b (2026-12-19) |
|---|---|---|
| Largest contentful paint (the hero heading), on Slow 4G (150 ms latency, 1.6 Mbps down) with a 4× slower CPU and a cold cache, at 390 × 844 and 1440 × 900, in English and Arabic | at most 2.5 s | 1.18 to 1.47 s, run on their own (`pnpm test:performance`) |
| Layout shift (CLS) | at most 0.01 | 0.0000 in all four |
| HTML, CSS and JavaScript before the first paint, gzipped | at most 40 KB | 17.6 KB |
| The 3D world (three.js and the scene), gzipped, loaded after the first paint | at most 160 KB | 139.3 KB (117.8 KB as Brotli) |
| Fonts | only what the language needs: about 56 KB for Latin, and about 23 KB more for Arabic | 54.9 KB, and 22.3 KB for Arabic |

- **The hero is text,** so the 3D world never delays the main content. A poster colour stands in until the world is ready.
- **Rendering:** a frame is drawn only when something moves. Nothing is drawn while the page is still or the tab is hidden, and the pixel ratio is capped at 2.
- **Compressed:** the build writes a Brotli and a gzip copy of each text file (`scripts/precompress.ts`), and the server sends them to browsers that accept them. Only these static files are compressed, never an API response (§8.3).
- **No shift when the fonts arrive:** the two Latin fonts are preloaded, and the text (with the header, lift panel and footer) stays hidden until they've loaded, for at most 3 seconds, so it first appears already in them. The fallback fonts are given matching metrics for each weight, for text shown without script or after that wait.
  - *Why not the usual ways:* swapping fonts on screen moved the hero by a line when the headline rewrapped (a shift of 0.024 on Slow 4G and on ordinary 4G alike), and `font-display: optional` kept the fallback font for the whole visit even on ordinary 4G.
- **Nothing heavy before the first paint:** the WebGL2 check, which sets up a GPU context, runs just after it.
- **No other shift:** the stage is fixed, and the screens and facts have reserved sizes.

## 8. Security

### 8.1 Keeping the CSP strict

- **The website runs under the app's CSP unchanged** (HDR-2, `src/server/security/headers.ts`).
- **Checked on 2026-12-14:** the prototype's production build, served with that exact CSP, had no violations, with three.js, the 3D screens and the fonts all working. The first try found small font files inlined as `data:` URLs; the app's build already turns that off (`assetsInlineLimit: 0`), and the prototype now does too.
- **The rules for the website's code:**
  - no inline scripts and no `<style>` blocks
  - styles set from script only through the CSSOM (`el.style…`), never a `style` attribute
  - no `data:` fonts, no `eval`
- **Everything is self-hosted:** three.js comes from npm and is bundled. There's no CDN, no analytics and no request to another site.

### 8.2 What the website doesn't do

- It sets no cookies, has no forms, and makes no calls to `/api`.
- It holds no personal data. The screens' fictional data is built into the page.
- The language choice is kept in `localStorage`, under the same key as the app's. It's a preference, not a token (GEN-3).

### 8.3 Threat model (GEN-1)

**Where untrusted data enters:** the address (`lang`, `country`, `calm` and the `#` stop), the language saved in `localStorage`, and the build's inputs (the jurisdiction code, security_Rules.md and the npm packages).

**What's worth protecting:** the visitor's browser, the truth of what the page claims, the CSP, the supply chain, and the visitor's battery.

| STRIDE | Abuse case | Defence | Test |
|---|---|---|---|
| Tampering | A crafted `?lang=`, `?country=` or `#` injects markup or script | Only allowed values are used. Text goes in with `textContent`. Lint bans `innerHTML`, `outerHTML`, `insertAdjacentHTML` and `document.write` in the website's code. | Crafted values change nothing and cause no CSP violation |
| Tampering | A translation string carries markup | Text is always set as text | Markup put in a string is shown as plain text |
| Spoofing | The page is framed for clickjacking | `frame-ancestors 'none'` and `X-Frame-Options: DENY`, already sent | The header test covers `/` |
| Information disclosure | The website leaks data from the API | It makes no API calls | The browser test sees no request to `/api` from `/` |
| Information disclosure | Compression reveals a secret in a response, guessed from its size (BREACH) | Only the build's static files are compressed. They hold no secrets and nothing from the request. API responses never are. | A server test: `/api/health`, asked for Brotli, comes back uncompressed |
| Tampering | A compromised three.js release | An exact version, the lockfile, install scripts off, a DEP-3 note, and `pnpm audit` in CI | CI's frozen-lockfile install and audit |
| Denial of service | The 3D world drains a weak phone | Drawing only on movement, pausing in a hidden tab, the pixel-ratio cap, and the calm version without WebGL2 or when saving data | No frames are drawn once the camera has settled |
| Repudiation, elevation of privilege | None: the website has no accounts and no actions of its own | — | — |
| *A false claim* (PRODUCT.md) | A fact on the page drifts from the code | The facts are computed from the code when the site is built | The truth tests in §5 |

**Rules touched:** HDR-2, INP-2, GEN-3, AUTH-1 (no change: `GET /` is already on the public list), SEC-4, DEP-1, DEP-3.

## 9. The demo company (T24d, approved 2026-12-14: GEN-2)

### 9.1 What it's for

"Also try a demo company": a way to look inside the app without signing up. app.md lists "a public demo login with data that resets on a schedule" under Deferred; approving this moves it into V1.

### 9.2 The options

- **B. A demo company for each visitor (recommended).**
  - **Try the demo** opens `/demo`. It explains the demo (everything is fictional, it's deleted after 2 hours, don't type real personal data) and asks for Sweden or Germany.
  - Starting it creates a fresh copy of that country's demo company, with its people and records, and signs the visitor in as its Owner.
  - Nobody sees anyone else's demo, so everything can be tried, including issuing an invoice.
- **A. One shared demo company, read only.** Simpler: no copies and no clean-up. But it needs a new read-only role in the permission matrix (ADM-3), visitors can't try anything that changes data, and everyone shares one account.
- **C. No live demo.** The website's screens are the demo. No risk and no work, and the **Try the demo** button goes.

### 9.3 Design (option B)

- **`POST /api/demo`:** public, with the CSRF token (SES-3), and a body of `{ "country": "SE" | "DE" }`, checked like any other (INP-1).
  - **Limits:** 3 per hour per IP (a new RATE-1 row), and at most 50 demo companies at once. Over either, it answers 429 with `Retry-After`, and the page says "The demo is busy. Try again in a few minutes."
  - **It creates** the company from that country's demo template: the same fictional people and records as the seed, with dates moved to today. The workspace address is `demo-` and 10 random characters.
  - **It signs the visitor in** as the demo Owner, with a new session for that workspace only (SES-1, SES-2). It's an Owner's session, so 15 idle minutes end it, and it ends anyway when the demo is deleted.
- **The demo Owner** has no password, and an address nobody can receive (`…@demo.invalid`). So nobody can sign in to it any other way, and it skips 2FA: an **AUTH-4 exception** (§9.5).
- **Demo companies are marked** (`companies.is_demo`). In a demo company:
  - no email leaves: invitations, alerts, password resets and notifications are dropped and logged
  - the Owner can't change the account's email, password or 2FA, or invite anyone
  - uploads, when the modules that need them exist, are limited to 10 files of 2 MB
  - every page has a banner: "Demo company. Everything here is fictional and is deleted at 15:40. Don't enter real personal data."
- **Clean-up:** a job every 10 minutes deletes demo companies older than 2 hours, with everything in them and their sessions. Their security events stay for 90 days (LOG-4).
- **Logged (LOG-1):** `demo_started`, `demo_refused` (with which limit) and `demo_deleted`.
- **Tenant isolation (TEN-1):** a demo company is an ordinary company, so the isolation sweep covers it.
- **When:** the demo shows the modules, so it's only worth building once most of them exist. **Recommended:** T24d runs after `insights`, before launch, and until then the website doesn't show **Try the demo**.

### 9.4 Threat model (GEN-1, option B)

| STRIDE | Abuse case | Defence | Test |
|---|---|---|---|
| Spoofing | A demo session is used on a real company, or on another demo | Each session belongs to one workspace (T19) | Refused in every other workspace |
| Spoofing | A visitor makes the demo account their own (sets an email or password, then signs in later) | Account changes are refused in demo companies, and the account is deleted after 2 hours | Each change is refused with 403 |
| Elevation of privilege | The demo Owner reaches another company's data | The company scope and the permissions guard | The TEN-1 sweep includes a demo company |
| Denial of service | A script creates demos to fill the database | 3 per hour per IP, 50 at once, a 2-hour life, upload limits | The 4th from one IP gets 429; the 51st at once gets 429 |
| Tampering | The demo is used to send spam or phishing (invitations, invoices by email) | No email leaves a demo company | Mailpit stays empty after every demo action that would send one |
| Information disclosure | A visitor types real personal data into a demo | The banner; nobody else can see it; it's deleted after 2 hours | The clean-up deletes every row of an expired demo |
| Information disclosure | Health data is typed into a demo (GEN-4) | No field asks for it; the banner; the 2-hour deletion | The DB-6 table stays free of health data |
| Repudiation | Abuse of the demo can't be traced | `demo_started` is stored with the IP for 90 days | The event is stored |

**Rules touched:** AUTH-1 (a new public route), AUTH-4 (an exception), SES-1, SES-2, SES-3, INP-1, RATE-1 (a new limit), TEN-1, LOG-1, DB-5, DB-6, GEN-2, GEN-4.

### 9.5 What the approval of option B means

- **AUTH-4 exception:** demo Owners skip 2FA, because the account holds only fictional data in a throw-away company and can't be signed in to any other way. Recorded in security_Rules.md's Exceptions table on approval.
- **RATE-1:** a new row, "Starting a demo: 3 per hour per IP, and 50 demo companies at once". Added to security_Rules.md on approval.
- **AUTH-1:** `POST /api/demo` joins the public routes in SPEC-platform §5.2 when T24d builds it, since a test fails if that list and the app's routes differ.
- **COMPLIANCE.md:** a demo company's data is fictional, or typed by a visitor, and is deleted after 2 hours. Added when T24d adds `companies.is_demo`, since a test checks every column there.

### 9.6 As built in T24d (2026-12-30)

- **Starting one:**
  - The company, its people and its records are the seed's own code (`src/server/modules/demo/fill.ts`), so a local `pnpm db:seed` and a visitor's demo always show the same. Filling one takes one to two seconds on the development computer. They're filled one at a time, so a burst doesn't slow the app for everyone.
  - The new company counts towards the 50 before it's filled, so two visitors can't both take the last place.
  - If the filling fails, the half-made company is deleted at once.
  - A visitor who was signed in to a company of their own is signed out of it, as with any sign-in. The page says so first.
  - At 50 demos, `Retry-After` is 10 minutes, which is how often the clean-up runs.
- **Its session** is an ordinary Owner's session: 15 idle minutes and 8 hours at most. It also ends at the demo's two hours, whether or not the clean-up has come by.
- **Nobody can come back to a demo** once it's signed out or idle, because there's nothing to sign in with. Its sign-in page and its other pages lead to `/demo`. When the demo has just ended or been left, the page says so.
- **What the demo refuses** (403 `DEMO_COMPANY`, logged as `access_denied` with the reason `demo-company`):
  - inviting someone or sending an invitation again, and every change to two-step sign-in
  - **every action that asks for a fresh code (ADM-2):** cancelling an issued invoice, bank details, the company's country, roles, switching people on or off, exports and deletions. The approved exception is for signing in only. The page says "The demo stops here" where the code would be asked for.
- **Emails** are dropped where every email leaves (`delivery.ts`), for whoever acts in a demo and for every address under `demo.invalid`.
- **Uploads:** the 10 files are counted over the demo's two hours, receipts and logos together. The 11th gets 409 `DEMO_UPLOADS_FULL`, and a file over 2 MB gets 422.
- **The address:** nobody can sign up with one that looks like a demo's (`demo-` and 10 characters). A deleted demo's address isn't reserved, since it's random and never used twice.
- **The clean-up** is `POST /api/jobs/demo-cleanup`, with the daily job's token (SPEC-privacy §11). The nightly job does it too, in case the 10-minute one has stopped.
- **Backups leave demo companies out,** both rows and files. Otherwise "deleted after 2 hours" would mean 30 days. Their security events are backed up like all others.
- **The banner** is on every page behind the demo's sign-in, with the time in the visitor's own time zone and language.
- **ERP System's privacy notice** has a section on the demo: the IP address and the browser, how long they're kept, and that nothing else is asked for.

## 10. Building it in the app (T24b)

### 10.1 How it fits

- **A second page in the same Vite build:** `src/client/website.html`, with its own small TypeScript entry and no React, so the first load stays small. The app's `index.html` and React stay as they are for every other path.
- **The server** sends `website.html` for `GET /` only, with `no-cache`, like `index.html`. Its access stays `public`.
- **The actions are ordinary links** into the app (`/login`, `/signup`, `/demo`). Links from the app back to `/` load the page fully, and the React route that sends `/` to `/login` goes.
- **three.js** is loaded with `import()` after the first paint, only when the world or the calm version's still frame needs it.
- **Text:** `src/client/website/locales/{en,sv,de,ar}.json`, of which only the active language loads. The key-parity test covers these files.
- **The language** comes from `?lang=`, then the choice saved by the app or the website, then the browser's language, then English. Choosing one saves it, so sign-in opens in the same language.
- **The country** comes from `?country=`; otherwise Germany when the language is German, and Sweden otherwise.
- **The screens** show the visitor's language and direction. *In the prototype they're in English in every language.*

### 10.2 Project structure

```
public/website-init.js              before the first paint: the language and direction, the world or the
                                    calm version, and the text held back for its fonts and its language
src/client/website.html             the website's page: a second Vite entry, no React
src/client/website/
  main.ts                           language, country, calm version, scroll driver, lift panel, phone menu
  timeline.ts (+ .test.ts)          the stops, the camera's legs, the copy's fades
  facts.ts (+ .test.ts)             the country facts, from src/shared/jurisdiction
  modules.ts                        which stops show a module, and which of them are Being built
  build-facts.ts (+ .test.ts)       at build time: the rule count, the built modules (app.md §5), and
                                    filling them into the page
  params.ts (+ .test.ts)            the allowed address values
  i18n.ts (+ .test.ts)              loading the active language; text always set as text
  content.ts                        the chunk loaded after the first paint: the facts and the screens
  dom.ts                            the element builder (no HTML strings)
  page.test.ts                      the page's own English text equals en.json
  screens/                          one file per screen; index.ts orders them and describes them for the
                                    calm version (+ screens.test.ts)
  world/                            three.js: layout, shaders, city, landmarks, office, the camera path
                                    (+ path.test.ts), and index.ts, the world itself
  locales/{en,sv,de,ar}.json        the website's text
  styles.css
src/server/http/static.ts           GET / sends website.html; compressed copies to browsers that accept them
scripts/precompress.ts              the build's .br and .gz copies (+ tests/precompress.test.ts)
scripts/website-budget.ts           fails CI when a size budget in §7 is broken (+ tests/website-budget.test.ts)
tests/website-init.test.ts          website-init.js agrees with params.ts
e2e/website.spec.ts                 the browser tests
e2e/demo.spec.ts                    the demo company's browser tests (T24d)
e2e/website-performance.spec.ts     paint and layout shift on Slow 4G, run on their own
```

### 10.3 Code style

```ts
// No HTML strings: every element is built with DOM calls, and text always goes in as text (INP-2).
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { className?: string; dir?: 'ltr' | 'rtl' } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.className) el.className = props.className;
  if (props.dir) el.dir = props.dir;
  el.append(...children); // strings become text nodes
  return el;
}
```

- **CSS** uses logical properties only (`inset-inline`, `margin-inline-start` and the like). A test scans the website's CSS for physical ones (`left`, `right`, `margin-left` and the like), as the app's check does for Tailwind classes.
- **Styles from script** only through the CSSOM (§8.1).
- **TypeScript** in strict mode, with the app's lint and formatting rules.

### 10.4 Tests

Each part is built with its tests (REV-2).

**Unit tests (Vitest):**
- the timeline: the spans, the camera's legs, the copy's fades and where each stop is reached
- the facts: each row equals the jurisdiction function's output, for both countries, in four languages
- the truth test: the website's built and **Being built** modules agree with app.md §5
- the rule count equals the headings in security_Rules.md
- the address values: only allowed ones are used
- the four languages have the same keys, and markup in a string is shown as text

**Browser tests (Playwright),** at 1440 × 900 and 390 × 844:
- every action and footer link leads to the right page
- no CSP violation in the world, the calm version, Arabic, and Germany
- no horizontal scroll from 360 px up
- reduced motion gives the calm version, with nothing animating
- the keyboard reaches every control in order, the lift links move to the right stop and focus its heading, and the focus never lands on hidden text
- deep links such as `/#invoices` open at that stop
- the country switch changes the facts and every screen
- no request goes to `/api` from `/`
- no frames are drawn once the camera has settled
- automatic accessibility checks find no WCAG 2.2 AA problem (with `@axe-core/playwright`, if approved in §11)
- the contrast behind the text at each stop

**Performance (in CI):** `e2e/website-performance.spec.ts` measures largest contentful paint and layout shift under the throttling in §7. It's a Playwright project of its own, run with one worker after the other browser tests, so nothing else competes for the CPU. `scripts/website-budget.ts` checks the sizes.

**Before it's done:** Impeccable's finish review, a check on a real phone, and screenshots for the CV.

### 10.5 Commands

```
# The prototype (design review only, not shipped)
fnm exec --using=24 node node_modules/vite/bin/vite.js --config scrollcraft/builds/website/vite.config.js --host 127.0.0.1

# T24b, in the app
pnpm dev                # the website at http://127.0.0.1:5173/
pnpm test               # unit and database tests
pnpm test:e2e           # build, then the browser tests
pnpm test:performance   # then the Slow 4G paint and layout-shift tests, one at a time
pnpm check:website      # after a build: the size budgets in §7
pnpm build              # the client, its compressed copies, and the server
```

## 11. Dependencies to add (approved 2026-12-14)

| Package | Licence | What for | When |
|---|---|---|---|
| `three` 0.187.x | MIT | The 3D world: the WebGL renderer, and the CSS3D renderer that places the HTML screens in it | T24b |
| `@axe-core/playwright` | MPL-2.0 | Automatic accessibility checks in the browser tests (development only) | T24b |
| `@types/three` 0.187.x | MIT | three.js's types, so the world is type-checked (development only). Approved by the owner during T24b. | T24b |

Both are free and open source, and the owner approved both with this spec. Motion isn't needed. Each gets a DEP-3 note in its pull request.

## 12. Boundaries

- **Always:**
  - every fact from the code (§5)
  - text set as text
  - a calm version of everything that moves
  - the app's CSP, unchanged
  - the budgets in §7, checked in CI
- **Ask first:**
  - any new dependency
  - stock photos, each download
  - any third-party service: analytics, a font or video host, a CDN
  - any change to the demo's design after approval (GEN-2)
  - loosening the CSP
- **Never:**
  - invented customers, testimonials, logos, numbers or quotes
  - inline scripts or styles
  - tracking or analytics
  - sound
  - taking over the scroll
  - GSAP

**Not in V1 (deferred):**
- a switch on the page for the calm version (the system setting decides)
- prerendering the facts and screens for visitors without JavaScript
- analytics
- stock photos
- a public page for each company

## 13. Open questions

*Answered 2026-12-14: the owner approved all six recommendations.*

1. **The demo: option B, A or C (§9.2), and when?**
   - **Recommended:** B, a demo company for each visitor, built as T24d after `insights` and before launch. Until then the website doesn't show **Try the demo**.
2. **The modules that aren't built yet.**
   - **Recommended:** show each one marked **Being built**, driven by app.md (§5), so the website can go live before every module exists.
   - **The alternative** is to keep the website off the live site until launch.
3. **The legal pages.** The footer links to Privacy, Imprint and Terms, which T29 builds, and a site aimed at Germany needs an imprint (Impressum).
   - **Recommended:** the website goes live only with T29's pages, so T29 comes before the next deploy that includes the website.
   - **The alternative** is a short imprint and privacy notice in T24b.
4. **A "Source code" link** to the public GitHub repository in the footer.
   - **Recommended:** yes. For a CV project, the code is part of the proof.
5. **The dependencies in §11:** `three` (MIT) and `@axe-core/playwright` (MPL-2.0).
   - **Recommended:** yes to both.
6. **The budgets in §7.**
   - **Recommended:** as written.

## 14. Acceptance criteria (app.md §5, website)

- [x] `/` shows the website, with **Log in** and **Create your company** in the header and the hero (T24b).
- [x] One section per module, the two countries with live facts, the four languages with Arabic mirrored, the security work, and a footer with the legal links (T24b).
- [x] Every fact comes from the code, and the truth tests pass (T24b).
- [x] WCAG 2.2 AA, with a calm version under reduced motion (T24b).
- [x] Largest contentful paint within 2.5 s on Slow 4G, layout shift at most 0.01, and the size budgets met (T24b).
- [x] The app's CSP unchanged, with no violations (T24b).
- [x] The full journey works end to end: website, sign-up, 2FA and the dashboard, then Log in, the workspace and an employee's sign-in (T24c).
- [x] The demo company (T24d).
