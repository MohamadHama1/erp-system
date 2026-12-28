# Spec: jurisdiction — V1

- **Module:** `jurisdiction` (app.md §4). Tasks T12–T16 in `tasks/todo.md`.
- **Status:** approved by the owner on 2026-11-29, with the recommendations for Open questions 1–3.
- **Sources checked:** 2026-11-29. Every value below links to its official source.

## 1. Objective

One place holds every rule that differs between Sweden and Germany. The rest of the app asks this module and never checks the country itself (CLAUDE.md).

**What it covers:**
- currency and time zone
- VAT rates and VAT calculation
- the small-business VAT exemption and its invoice note
- validators for company IDs, VAT numbers and bank details
- public holidays
- required invoice fields
- minimum annual leave
- record retention periods
- which legal pages a company's site needs

**What it is:**
- Pure TypeScript functions in `src/shared/jurisdiction/`, used by the server and, for previews, by the browser.
- No database, no network and no clock. A function that depends on a date takes it as a parameter.
- 100% branch coverage (app.md §5).

**Not legal advice.** The app isn't certified accounting software (app.md §2). The module encodes the rules below as published on the date checked, and §9 says how they're kept current.

## 2. The interface

Every country pack implements one interface, so adding a country means adding one pack.

```ts
type CountryCode = 'SE' | 'DE';

interface Jurisdiction {
  code: CountryCode;
  currency: { code: 'SEK' | 'EUR'; minorUnits: 2 };
  timeZone: 'Europe/Stockholm' | 'Europe/Berlin';
  vat: {
    rateTable: Dated<VatRate>[]; // every rate, past and present
    rates(on: IsoDate): VatRate[]; // rates in force on that date
    rate(id: VatRateId, on: IsoDate): VatRate | undefined; // e.g. 'food' on the day of supply
    rateChange(id: VatRateId, from: IsoDate, to: IsoDate): IsoDate | undefined; // the first day it changes within a period (T43)
    smallBusinessExemption: Dated<SmallBusinessExemption>[];
  };
  validators: Validators; // §5
  holidays(year: number, options?: HolidayOptions): Holiday[]; // §6
  readonly holidaysByState: boolean; // §6: whether the federal state has to be known (T35)
  invoiceRules: InvoiceRules; // §7: requiredFields, fieldsFor(situation), the notes
  municipalHolidays(state): MunicipalHoliday[]; // §6: the town-only days a company can switch on (T36)
  leave: { minimumDays(workdaysPerWeek: number): number; source; firstYear; carryOver; … }; // §8
  companyTerms: CompanyTerms; // §7: what documents call the company's numbers, in each language (T42)
  retention: { years: Record<RecordType, number>; keepUntil(type, day): IsoDate; source }; // §8
  legalPages: LegalPage[]; // §8
}

function getJurisdiction(code: CountryCode): Jurisdiction; // an unknown code is a type error
```

**The currencies are in a file of their own** (`currency.ts`, T53), and both packs take theirs from it. Showing an amount needs nothing else, so the app's first page doesn't have to load every rule of both countries (SPEC-platform §8.7).

**Dated values.** Anything the law can change carries its validity and its source:

```ts
interface Dated<T> {
  value: T;
  validFrom: IsoDate; // inclusive
  validTo?: IsoDate; // inclusive; missing = until further notice
  source: { title: string; url: string; checked: IsoDate };
}
```

Sweden's temporary food VAT (§3) is why: a rate can apply only between two dates, and a supply made outside them must not get it.

## 3. Values per country

| | Sweden | Germany |
|---|---|---|
| **Currency** | SEK, 2 decimals (ISO 4217) | EUR, 2 decimals (ISO 4217) |
| **Time zone** | `Europe/Stockholm` ([IANA time zone database](https://www.iana.org/time-zones)) | `Europe/Berlin` (IANA) |
| **VAT rates** | 25%, 12%, 6%, and 0% for exempt sales. Food is temporarily **6% instead of 12%**, from 2026-04-01 to 2027-12-31; restaurant meals stay 12%. The law already sets food back to 12% from 2028-01-01 (9 kap. 3 § in its 2028 wording, Lag 2026:118). [Skatteverket: momssatser](https://www.skatteverket.se/foretag/moms/saljavarorochtjanster/momssatserochundantagfranmoms.4.58d555751259e4d66168000409.html), [Skatteverket: livsmedelsmomsen sänks](https://www.skatteverket.se/omoss/pressochmedia/nyheter/2026/nyheter/livsmedelsmomsensankstill6procent.5.70685bee19c85dd5dd0a3f.html) | 19%, 7%, and 0% for exempt sales. [§ 12 UStG](https://www.gesetze-im-internet.de/ustg_1980/__12.html) |
| **Small-business exemption** | **Momsbefrielse.** Turnover of at most **SEK 120,000** a year, and not above it in either of the two previous years. Raised from SEK 80,000 on 2025-01-01. It's voluntary. [Skatteverket: momsbefrielse](https://www.skatteverket.se/momsbefrielse), [Skatteverket: höjd omsättningsgräns](https://www.skatteverket.se/omoss/pressochmedia/nyheter/2024/nyheter/hojdomsattningsgransformoms.5.262c54c219391f2e9633e61.html) | **Kleinunternehmer.** Previous-year turnover of at most **€25,000** and current-year turnover of at most **€100,000** (from 2025-01-01). The exemption ends with the sale that crosses €100,000. [§ 19 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html), [BMF-Schreiben 18.03.2025](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-03-18-sonderregelung-kleinunternehmer.pdf?__blob=publicationFile) |
| **Company IDs** | Organisationsnummer: 10 digits, the 3rd at least 2, ending in a check digit ([Skatteverket: field documentation](https://www.skatteverket.se/download/18.1927c51b15e7ee438721ff0/1506342397217/atagande_20170921.pdf)). Momsregistreringsnummer: `SE` + 12 digits, the organisationsnummer + `01` ([BZSt: EU VAT-ID formats](https://www.bzst.de/SharedDocs/Downloads/DE/Merkblaetter/ust_idnr_aufbau.pdf?__blob=publicationFile&v=8)). F-skatt status ([Skatteverket: F-skatt](https://www.skatteverket.se/foretag/drivaforetag/startaochregistrera/fochfaskatt.4.58d555751259e4d661680006355.html)). | Steuernummer (from the Finanzamt). USt-IdNr. (`DE` + 9 digits, from the BZSt). [BZSt: Aufbau der USt-IdNr.](https://www.bzst.de/SharedDocs/Downloads/DE/Merkblaetter/ust_idnr_aufbau.pdf?__blob=publicationFile&v=8) |
| **Payment details** | Bankgiro: 7–8 digits, modulus-10 check digit ([Bankgirot](https://www.bankgirot.se/globalassets/dokument/anvandarmanualer/10-modul.pdf)). Plusgiro. IBAN: 24 characters ([SWIFT IBAN registry](https://www.swift.com/sites/default/files/files/IBAN_Registry.pdf)). | IBAN: 22 characters ([SWIFT IBAN registry](https://www.swift.com/sites/default/files/files/IBAN_Registry.pdf)). BIC (ISO 9362). |
| **Invoice law** | [Mervärdesskattelag (2023:200)](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/mervardesskattelag-2023200_sfs-2023-200/), 17 kap. 24 § | [§ 14 Abs. 4 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html), [§ 33](https://www.gesetze-im-internet.de/ustdv_1980/__33.html) and [§ 34a UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__34a.html) |
| **Bookkeeping rules** | [Bokföringslagen (1999:1078)](https://data.riksdagen.se/dokument/sfs-1999-1078.html) | GoBD, [§ 147 AO](https://www.gesetze-im-internet.de/ao_1977/__147.html) |
| **Record retention** | 7 years after the end of the calendar year in which the financial year ended (BFL 7 kap. 2 §). [BFN: arkivering](https://www.bfn.se/fragor-och-svar/arkivering/) | 10 years for books and annual accounts, **8 years for receipts and invoices** (Buchungsbelege), 6 years for business letters and other records (§ 147 Abs. 3 AO) |
| **Public holidays** | National days in [Lag (1989:253) om allmänna helgdagar](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-1989253-om-allmanna-helgdagar_sfs-1989-253/), plus the de-facto days off (§6) | Per federal state. Only German Unity Day is federal law; 9 days apply in every state through the state laws. [BMI: Feiertage](https://www.bmi.bund.de/DE/themen/verfassung/staatliche-symbole/nationale-feiertage/nationale-feiertage-node.html) |
| **Minimum annual leave** | 25 days ([Semesterlag (1977:480) 4 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/semesterlag-1977480_sfs-1977-480/)) | 24 working days on a 6-day week ([§ 3 BUrlG](https://www.gesetze-im-internet.de/burlg/__3.html)), which is 20 days on a 5-day week |
| **Legal pages** | Privacy notice (*integritetspolicy*), required by GDPR Art. 13 | Privacy notice (*Datenschutzerklärung*, GDPR Art. 13) and *Impressum* ([§ 5 DDG](https://www.gesetze-im-internet.de/ddg/__5.html), which replaced § 5 TMG in 2024) |

## 4. Money and VAT

**Money:**
- Amounts are integers in minor units (öre, cents) with a currency code, never floats (plan.md decision 4).
- VAT rates are integers in basis points: 25% is `2500`.
- Quantities are integers in thousandths, so 7.5 hours is `7500`.
- Every result is checked with `Number.isSafeInteger`. An overflow throws instead of rounding silently.

**Rounding:** half away from zero, to the currency's minor unit. For positive amounts this is the usual "half-up". Away from zero means a cancellation invoice (negative amounts) mirrors the original to the öre or cent.

**Totals (INP-4).** The server always calculates them. The browser may run the same code for a live preview, but the server's result is the one stored.
1. **Line net** = quantity × unit price, rounded.
2. **Net per rate** = the sum of the line nets with that rate.
3. **VAT per rate** = net per rate × rate, rounded once per rate (app.md §5).
4. **Total** = all nets + all VAT.

This matches what both laws require the invoice to show: the taxable amount and the tax per rate (ML 17 kap. 24 §, § 14 Abs. 4 Nr. 7–8 UStG). Neither law prescribes a rounding method, so this is the app's policy.

**Worked examples** (these become test cases in T13):

| Country | Lines | Net per rate | VAT per rate | Total |
|---|---|---|---|---|
| SE | 7.5 h × 1,100.00 at 25%; 2 × 199.00 at 6% | 8,250.00 at 25%; 398.00 at 6% | 2,062.50; 23.88 | **SEK 10,734.38** |
| DE | 12 h × 95.00 at 19%; 1 × 24.90 at 7% | 1,140.00 at 19%; 24.90 at 7% | 216.60; 1.74 (from 1.743) | **€1,383.24** |
| DE, Kleinunternehmer | 12 h × 95.00 | 1,140.00, exempt | none, plus the § 19 note | **€1,140.00** |
| Rounding | 1 × 0.50 at 25% | 0.50 | 0.13 (from 0.125, half away from zero) | 0.63 |
| Cancellation | the SE example, negated | −8,250.00; −398.00 | −2,062.50; −23.88 | **SEK −10,734.38** |

**The VAT inside an amount** (added 2026-12-25, built in T50 for expenses): amount × rate ÷ (100% + rate), rounded once, half away from zero. The rest is the amount without VAT, so the two always add up to what was paid.

| Country | Paid | VAT inside | Without VAT |
|---|---|---|---|
| SE | 1,250.00 at 25% | 250.00 | 1,000.00 |
| SE | 199.00 at 6% | 11.26 (from 11.264) | 187.74 |
| DE | 24.90 at 7% | 1.63 (from 1.629) | 23.27 |

**Small receipts** (added 2026-12-25, built in T50 with their sources): up to SEK 4,000 (ML 17 kap. 26 §) or €250 (§ 33 UStDV), VAT included, a receipt doesn't have to name the buyer for its VAT to be deducted. `finance` shows a hint above that (SPEC-finance §6).

**Which rate (corrected 2026-12-23, T37):** the one in force on the last day of supply. This spec used to say the invoice date, but both laws go by the supply (SPEC-sales §2, with the sources). `vat.rate(id, on)` takes any date, so T43 only corrected the code's comments. `vat.rateChange(id, from, to)` (T43) finds the first day a rate changes within a period, because such a period needs one invoice for each rate.

**Small-business exemption:** a company setting that the Owner declares; the app can't know the company's whole turnover.
- While it's on, every rate is replaced by "exempt", and the invoice carries the country's note (§7).
- The app warns, but doesn't block, when the company's invoiced total this year passes the threshold in force.

## 5. Validators (T14)

Each validator returns `{ ok: true, normalized }` or `{ ok: false, reason }`, never throws, and never echoes the input in the reason. The reason is a code: `format`, `length` or `check-digit`.

Each pack's `validators` has `taxNumber` (SE organisationsnummer, DE Steuernummer), `vatNumber` (SE momsregistreringsnummer, DE USt-IdNr.), `bankgiro` and `plusgiro` (SE only), and `postalCode`, `iban` and `bic` (both). Plusgiro and the postal codes came with the company profile (T27, SPEC-company §3).

| Validator | Rule | Source |
|---|---|---|
| **Organisationsnummer** | 10 digits, with an optional hyphen after the 6th. The 3rd digit is 2 or more for legal entities. Luhn check digit. A sole trader's number is their personnummer, and sole traders are allowed (Open question 1), so any 3rd digit passes. | Skatteverket's field documentation (the 3rd digit is at least 2; the last is a check digit) |
| **Swedish VAT number** | `SE` + a valid 10-digit organisationsnummer + `01` (14 characters) | Skatteverket |
| **USt-IdNr.** | `DE` + 9 digits. **Format only:** the BZSt publishes the format but not the check-digit method, so none is applied (app.md §5 says "format check"). | [BZSt](https://www.bzst.de/SharedDocs/Downloads/DE/Merkblaetter/ust_idnr_aufbau.pdf?__blob=publicationFile&v=8) |
| **Steuernummer** | Digits with the usual separators, 10–13 digits. **Format only:** the check differs by state. | [BZSt: Aufbau Steuernummer im Bundesschema](https://www.bzst.de/SharedDocs/Downloads/DE/WIdNr/AufbauSteuernummerBundesschema.pdf?__blob=publicationFile&v=3) |
| **IBAN** | ISO 13616: the country's fixed length (SE 24, DE 22), check digits 02–98, and the mod-97 checksum. Any IBAN country is accepted. Other countries are held to ISO 13616's 15–34 characters, since SWIFT's site refuses automated downloads of the registry; the checksum still catches typing errors. | [SWIFT IBAN registry](https://www.swift.com/sites/default/files/files/IBAN_Registry.pdf) |
| **BIC** | ISO 9362: 8 or 11 characters: a 4-character party prefix, a 2-letter country, a 2-character location and an optional 3-character branch. The prefix may hold digits, which is the more permissive reading of ISO 9362:2014. | ISO 9362 |
| **Bankgiro** | 7 or 8 digits, with an optional hyphen. Modulus-10 check digit, weighted 2-1 from the right. | [Bankgirot: beräkning av kontrollsiffra](https://www.bankgirot.se/globalassets/dokument/anvandarmanualer/10-modul.pdf) (examples 991-2346 and 5555-5551) |
| **Plusgiro** | Up to 10 digits, written with spaces or a hyphen before the last, like 12 34 56-6. Modulus-10 check digit on the number's own digits (leading zeros don't change the sum). Normalized to `123456-6`. Added in T27. | Bankgirot, "Bankernas kontonummer" (2024-02-22), type 2, comment 3 |
| **Postal codes** | SE: 5 digits, normalized with a space after the third (`111 47`). DE: 5 digits (`50667`). Format only. Added in T27. | PostNord, "Postnummersystemet i Sverige"; Deutsche Post, "25 Jahre fünfstellige Postleitzahlen" |
| **VAT IDs of the whole EU** | The European Commission's format for each of the 27 member states and Northern Ireland (`XI`), with Greece as `EL`. **Format only,** except Swedish and German numbers, which keep their own checks above. Not part of a pack, since a customer can be in any country: `validateEuVatNumber` in `eu-vat.ts`, with `euVatExample` for the form's hint. Added in T32. | [VIES, Question 11](https://ec.europa.eu/taxation_customs/vies/#/faq) |

**Number formats (T27):** each pack's `numbering` gives the default quote and invoice patterns: SE `O-{YYYY}-{0001}` and `F-{YYYY}-{0001}`, DE `AN-{YYYY}-{0001}` and `RE-{YYYY}-{0001}`. `src/shared/company/numbering.ts` reads and formats them.

**German states (T27):** `states.ts` names the 16 states as their own governments write them (Baden-Württemberg … Thüringen), in German in every language, for the company page's state list.

**Personal data:** a Swedish sole trader's organisationsnummer is their personnummer, which is personal data. The demo only ever holds fictional numbers (app.md §2), and COMPLIANCE.md records the field as personal (Open question 1).

## 6. Public holidays (T15)

`holidays(year, options)` returns dated, named days off for any year from 2023 to 9999, in date order. 2023 is the year of the latest rule change (Mecklenburg-Vorpommern's Frauentag). Easter-based days are calculated (the Gregorian computus), never hardcoded.

Each day comes back with a stable `id` (which the app's languages translate), its official `name`, a `scope` (`national`, `state` or `some-municipalities`), a `kind` (`public-holiday` or `de-facto`) and the `source` it comes from. The options are the company's federal state, whether Sweden's de-facto days count, and which town-only days are switched on.

**Sweden** ([Lag 1989:253](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-1989253-om-allmanna-helgdagar_sfs-1989-253/)):
- **Fixed dates:** nyårsdagen 1 Jan, trettondedag jul 6 Jan, första maj, nationaldagen 6 Jun, juldagen 25 Dec, annandag jul 26 Dec.
- **Easter-based:** långfredagen, påskdagen, annandag påsk, Kristi himmelsfärdsdag (39 days after Easter), pingstdagen (49 days after).
- **Moving Saturdays:** midsommardagen is the Saturday from 20 to 26 June; alla helgons dag is the Saturday from 31 Oct to 6 Nov.
- **De-facto days off:** midsommarafton, julafton and nyårsafton. They aren't public holidays in law; Riksdagen's preparatory works say they're treated like them in some contexts ([prop. 1988/89:114](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/proposition/om-allmanna-helgdagar_gc03114/)), and [Semesterlag (1977:480) 3 a §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/semesterlag-1977480_sfs-1977-480/) treats them like Sundays for annual leave. They're **on by default** and can be switched off per company (app.md §2).

**Germany:**
- **Every state:** Neujahr, Karfreitag, Ostermontag, 1. Mai, Christi Himmelfahrt, Pfingstmontag, Tag der Deutschen Einheit (3 Oct), and both Weihnachtstage.
- **State-wide extra days.** All 16 were checked against the state laws on their official sites on 2026-11-29; `holidays.ts` links each one.

| State | Extra public holidays |
|---|---|
| Baden-Württemberg | Heilige Drei Könige, Fronleichnam, Allerheiligen |
| Bayern | Heilige Drei Könige, Fronleichnam, Allerheiligen |
| Berlin | Internationaler Frauentag (8 Mar) |
| Brandenburg | Ostersonntag, Pfingstsonntag, Reformationstag |
| Bremen, Hamburg, Niedersachsen, Schleswig-Holstein | Reformationstag |
| Hessen | Fronleichnam |
| Mecklenburg-Vorpommern | Internationaler Frauentag, Reformationstag |
| Nordrhein-Westfalen, Rheinland-Pfalz | Fronleichnam, Allerheiligen |
| Saarland | Fronleichnam, Mariä Himmelfahrt, Allerheiligen |
| Sachsen | Reformationstag, Buß- und Bettag (the Wednesday from 16 to 22 Nov) |
| Sachsen-Anhalt | Heilige Drei Könige, Reformationstag |
| Thüringen | Weltkindertag (20 Sep), Reformationstag |

- **One-off days:** Berlin had 8 May 2025 off (the 80th anniversary of the liberation, [berlin.de](https://www.berlin.de/aktuelles/9188766-958090-einmaliger-feiertag-am-8-mai-2025.html)) and has 17 June 2028 (the 75th anniversary of the 1953 uprising, FeiertG BE § 1).
- **Without a federal state,** Germany gives only the nine days every state has.

- **Days in only some towns:** Mariä Himmelfahrt in Bayern's mainly Catholic municipalities, Fronleichnam in some municipalities of Sachsen and Thüringen, and the Augsburger Friedensfest (8 Aug, Augsburg). These are returned as `scope: 'some-municipalities'` and are **off by default**; a company switches them on in its settings (Open question 3, built in T36). `municipalHolidays(state)` says which ones a state has.
- The company's federal state is a company setting (app.md §4, `company`).

**Tests:** every day for 2025–2030 in both countries and all 16 states, against published calendars.

## 7. Invoice rules (T16)

**Required fields on a full invoice.** The `sales` module must fill every one, and a test checks each country's list.
- In the code, each field quotes its law word for word, with its paragraph, and says when it applies. `invoiceRules.fieldsFor(situation)` gives the fields one invoice needs.
- The situation covers the small-business exemption, lines at the exempt rate, a supply date that differs, F-skatt, an aktiebolag (T43) and a GmbH.
- Items for situations V1 never issues, such as reverse charge, self-billing and margin schemes, are listed but never required (§13).

| Field | SE (ML 17 kap. 24 §) | DE (§ 14 Abs. 4 UStG) |
|---|---|---|
| Issue date | yes | yes |
| Unique sequential number (one or more series) | yes | yes |
| Seller's name and address | yes, in full | yes, in full |
| Buyer's name and address | yes, in full | yes, in full |
| Seller's VAT number | the momsregistreringsnummer, when the company is registered for VAT (not under momsbefrielse) | the USt-IdNr. or, if there is none, the Steuernummer (a Kleinunternehmer has one too) |
| Quantity and kind of goods, or scope and kind of service | yes | yes |
| Date of supply | only if it differs from the issue date | always (the Leistungszeitpunkt), even when it's the issue date |
| Net amount per rate or exemption, with discounts | yes | yes |
| VAT rate, and VAT amount per rate | yes | yes |
| Why no VAT is charged, when it isn't | a reference to the rule | the exemption note |
| F-skatt | "Godkänd för F-skatt", when the company has it. The payer may rely on it when it's stated in a document such as the invoice ([SFL 10 kap. 12 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/skatteforfarandelag-20111244_sfs-2011-1244/), [Skatteverket](https://www.skatteverket.se/foretag/drivaforetag/startaochregistrera/fochfaskatt.4.58d555751259e4d661680006355.html)) | — |
| Company details for an aktiebolag or a GmbH | company name, seat and org. number ([ABL 28 kap. 5 §](https://data.riksdagen.se/dokument/sfs-2005-551.html), T43) | legal form, registered office, register court and number, managing directors ([§ 35a GmbHG](https://www.gesetze-im-internet.de/gmbhg/__35a.html)) |

Sources for the lists: [riksdagen.se, ML (2023:200)](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/mervardesskattelag-2023200_sfs-2023-200/), [Skatteverket: momslagens regler om fakturering](https://www.skatteverket.se/foretag/moms/saljavarorochtjanster/momslagensregleromfakturering.4.58d555751259e4d66168000403.html) and [§ 14 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html). T16 copies each item verbatim from the law into the code, with its paragraph.

**Simplified invoices.** Sweden allows them up to SEK 4,000 including VAT; Germany allows Kleinbetragsrechnungen up to €250 (§ 33 UStDV) and simplified Kleinunternehmer invoices (§ 34a UStDV). **The app always issues full invoices.** They satisfy both laws, and that's simpler and safer.

**The company's own details** have names in each document language (`companyTerms`, T42): "Org.nr" and "Momsreg.nr" in Sweden, "Steuernummer" and "USt-IdNr." in Germany, and for a GmbH the seat, court, register number, managing directors and supervisory board.

**Exemption notes** (copied verbatim, by invoice language, in T16):

| | SV | DE | EN |
|---|---|---|---|
| SE momsbefrielse | "Försäljningen är undantagen från momsplikt enligt 18 kap. 4 § mervärdesskattelagen." | a faithful translation | "The sale is exempt from VAT under Chapter 18, Section 4 of the Swedish VAT Act (mervärdesskattelagen)." |
| DE § 19 UStG | a faithful translation | "Für diese Leistung gilt die Steuerbefreiung für Kleinunternehmer (§ 19 UStG)." | "The small-business exemption (Kleinunternehmer, § 19 UStG) applies to this supply, so no VAT is charged." |

Where the wordings come from (checked 2026-11-29):
- **Sweden:** Skatteverket says the invoice must state "att försäljningen är undantagen från momsplikt" ([momsbefrielse](https://www.skatteverket.se/momsbefrielse)). ML 17 kap. 24 § 13 a) asks for a reference to the provision, which is 18 kap. 4 §, and 18 kap. 41 § says VAT must not be shown.
- **Germany:**
  - Since 2025, [§ 34a Satz 1 Nr. 5 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__34a.html) asks for a note "dass für die Lieferung oder sonstige Leistung die Steuerbefreiung für Kleinunternehmer gilt (§ 19 des Gesetzes)", and the note above takes those words.
  - The BMF-Schreiben of 18.03.2025 accepts any wording that names the exemption clearly; its example is "steuerfreier Kleinunternehmer".
  - **This replaces the draft's "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet."**, which says no VAT is charged but doesn't name the exemption in the 2025 regulation's words.

**German e-invoicing (a known gap, Open question 2).**
- Since 2025, German businesses must be able to receive structured e-invoices (XRechnung or ZUGFeRD).
- Issuing PDF invoices to other German businesses is allowed only until **2026-12-31**, or **2027-12-31** for companies whose previous-year turnover was at most €800,000. Kleinunternehmer are exempt.
- [BMF: FAQ E-Rechnung](https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html), [BMF-Schreiben 15.10.2025](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-10-15-einfuehrung-obligatorische-e-rechnung.pdf?__blob=publicationFile).
- V1 makes PDF invoices, as PDF/A-3, which ZUGFeRD needs. The owner decided on 2026-12-23 that ZUGFeRD is the first extension after V1. Until then, the app says when a PDF isn't enough (SPEC-sales §10).
- **In the code (T43):** `invoiceRules.eInvoices.noticeFor(sale)`, which only Germany has. It answers whether a PDF is still allowed, allowed for small sellers only, or no longer enough, with the dates and the turnover limit. It answers nothing for private or foreign buyers, a Kleinunternehmer, a wholly exempt sale, or up to €250 with VAT.
- **The dates go by the day of supply too** ([§ 27 Abs. 38 UStG](https://www.gesetze-im-internet.de/ustg_1980/__27.html), read 2026-12-24): the first exception covers supplies made by the end of 2026 and invoiced by then, and the second covers supplies made in 2027. What was done in 2026 and is invoiced in 2027 falls under neither.

## 8. Leave, retention and legal pages (T16)

**Minimum leave:**
- **SE:** 25 days a year (Semesterlag 4 §).
- **DE:** 24 working days on a 6-day week (§ 3 BUrlG), scaled to the person's week: `24 × workdaysPerWeek / 6`, which is 20 for 5 days.
- In the code: `leave.minimumDays(workdaysPerWeek)`, for 1 to 7 working days a week. In Sweden the week length doesn't change the 25 days.
- The `staff` module uses these as the floor. A company may give more.

**Leave requests** (T35, sources checked 2026-12-22):

| | SE | DE | In the code |
|---|---|---|---|
| The leave year | 1 April to 31 March (Semesterlag 3 §) | The calendar year (§ 1 BUrlG) | `leave.yearOf(day)` |
| Ill during vacation: the days go back | If the employee asks without delay (Semesterlag 15 §) | For days a doctor's certificate covers (§ 9 BUrlG) | `leave.illness` |
| Half days | Not in the law, which counts whole days (Semesterlag 3 a §), so they're the company's own arrangement | Nothing to say | `leave.wholeDays` |

**The balance** (T36, sources checked 2026-12-22):

| | SE | DE | In the code |
|---|---|---|---|
| The year a job starts in | 5 days when it starts after 31 August (Semesterlag 4 §) | One twelfth for each full month when it starts on 1 July or later (§ 5 BUrlG; BAG, 9 AZR 179/15). Half a day or more rounds up to a whole one | `leave.firstYear` |
| Days left at the end of the year | Paid days above 20 can be saved for up to five years (Semesterlag 18 §) | They carry over only for pressing reasons, and then for the first three months (§ 7 Abs. 3 BUrlG) | `leave.carryOver` |

`firstYear` counts in half days, from whatever the company gives a year, and never gives less than the law. `carryOver` is only shown: the app never moves or cancels days itself (SPEC-staff §7).

**Retention:** in whole years, counted from the end of the year the record belongs to. The `privacy` module (T30) deletes nothing earlier.

| Record type | SE | DE |
|---|---|---|
| Invoices, receipts and other vouchers | 7 | 8 |
| Books, ledgers and annual accounts | 7 | 10 |
| Business letters and other records | 7 | 6 |

**In Sweden, the 7 years start after the calendar year in which the company's financial year ended,** and the app doesn't know that year. So `retention.keepUntil(type, day)` counts one year more there (T42): an invoice is kept to the end of the 8th year after its year of issue, as in Germany (SPEC-sales §11).

**Legal pages** (the `privacy` module writes them in T29):
- **SE:** a privacy notice.
- **DE:** a privacy notice and an Impressum.
- **Cookies:** the app sets only cookies it needs to work, so neither country requires a consent banner (TDDDG § 25 Abs. 2, the Swedish LEK). A new cookie that isn't strictly necessary would reopen this.

## 9. Keeping the rules current

- Every value has a source and a `checked` date.
- **Before each production deploy and at least yearly:**
  - a test fails when any source is more than 12 months past its `checked` date, so the values get reviewed
  - a test fails when a dated value ends within the next 90 days with nothing following it. (Sweden's temporary food rate ends on 2027-12-31, but the law already sets what follows it.)
- A change of law is a new `Dated` entry, not an edit, so old invoices keep the rules they were issued under.

## 10. Adding a country

1. A new pack file, `src/shared/jurisdiction/<cc>.ts`, written to satisfy `Jurisdiction`. TypeScript then reports anything missing.
2. Its code added to `CountryCode`.
3. A source for every value.
4. The same tests, run against the new country.

No other module changes. That's the point of the interface.

## 11. Tests

- **Coverage:** 100% branch coverage of `src/shared/jurisdiction/`, enforced in CI from T13.
- **Cases:** the worked examples in §4, plus valid and invalid examples for every validator (Skatteverket's own number 202100-5448, Bankgirot's 991-2346 and 5555-5551, SWIFT's sample IBANs).
- **Holidays:** 2025–2030 for Sweden and all 16 states, with Easter checked against the PTB's table for 1980–2031.
- **Integers:** a test that no function returns a non-integer amount, and that overflow throws.
- **Freshness:** the tests in §9.
- **No other test packages.** Plain table-driven Vitest tests are enough, measured by Vitest's coverage tool (`@vitest/coverage-v8`, MIT, approved by the owner on 2026-11-29).

## 12. Threat model (GEN-1)

- **Untrusted input:** amounts, quantities, dates and ID strings typed by users. They reach this module only after Zod has checked their shape (INP-1); this module checks their meaning.
- **Worth protecting:** the correctness of money and tax, and so the company's books and the customer's trust.
- **Tampering:** the browser could send its own totals. The server recalculates every total and ignores the browser's (INP-4). Pure, integer-only code removes floating-point drift.
- **Repudiation:** issued invoices are locked (sales); a dated rule keeps the VAT rate that was in force on the day of supply.
- **Information disclosure:** validators never echo input in their reasons. A Swedish sole trader's organisationsnummer is personal data (§5).
- **Denial of service:** inputs are bounded by Zod (lengths, counts), and every function is linear in its input.
- **Rules touched:** INP-4, INP-1 (with platform), REV-2.

## 13. Not in V1

- Reverse charge, cross-border EU sales and export (*omvänd betalningsskyldighet*, *Steuerschuldnerschaft des Leistungsempfängers*)
- Margin schemes, ROT/RUT, and construction-specific rules
- E-invoicing (XRechnung, ZUGFeRD, Peppol): see §7
- A product catalogue that maps goods to VAT rates; users pick the rate per line
- Live checks against VIES or Bolagsverket, which would mean new third-party services (GEN-2)
- A check digit for the USt-IdNr. and per-state Steuernummer checks

## 14. Open questions

*Answered 2026-11-29: the owner approved all three recommendations.*

1. **Swedish sole traders** (*enskild firma*), whose organisationsnummer is a personnummer. Recommended: **allow them**, record the field as personal data in COMPLIANCE.md, and keep the demo to fictional numbers.
2. **German e-invoicing from 2027/2028.** Recommended: **keep it deferred for the CV demo**, show a short notice on German invoices that structured e-invoices are planned, and look at ZUGFeRD again in the `sales` spec (T37).
3. **Holidays in only some towns** (Bayern's Mariä Himmelfahrt and the like). Recommended: **off by default**, and a company can switch each one on. Built in T36, on the company page.

## 15. Acceptance criteria (app.md §5, jurisdiction)

- [x] One pack per country behind `Jurisdiction`. `getJurisdiction` takes only known codes (T13).
- [x] VAT rates as dated values, and totals calculated per rate on the net sum with half-away-from-zero rounding, in integer minor units. The worked examples pass (T13).
- [x] Validators for organisationsnummer, the Swedish VAT number, the USt-IdNr. format, the Steuernummer format, IBAN, BIC and Bankgiro (T14).
- [x] Holidays for any year: Sweden with the de-facto days, and Germany per state, tested for 2025–2030 (T15).
- [x] Required invoice fields per country with their sources, and the exemption notes as worded in §7 (T16).
- [x] Minimum leave, retention years and legal pages per country (T16).
- [x] Freshness tests on every source and dated value (T13 onwards).
- [x] 100% branch coverage.
