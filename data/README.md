# Data files

Files the server reads at startup, and the photos the demo companies start with (`demo-receipts/`). They're never served to the browser: only `dist/client` is (SEC-4).

## breached-passwords.txt

The breached-password list for AUTH-3. A new password is refused if it's on this list, or if it's on the list once its trailing digits and symbols are removed, so `password1234` and `Password1234!` are both refused (`src/server/modules/identity/passwords.ts`).

| | |
|---|---|
| **What** | The 100,000 most common passwords in the "10 million passwords" set, one per line |
| **From** | SecLists, `Passwords/Common-Credentials/xato-net-10-million-passwords-100000.txt` ([GitHub](https://github.com/danielmiessler/SecLists/blob/master/Passwords/Common-Credentials/xato-net-10-million-passwords-100000.txt)) |
| **Licence** | MIT, copyright (c) 2018 Daniel Miessler. The full text is in [SECLISTS-LICENSE.txt](SECLISTS-LICENSE.txt). |
| **Downloaded** | 2026-11-29, with the owner's approval (T18) |
| **Size** | 781,879 bytes, 100,000 lines |
| **SHA-256** | `1472aafa2561df5e3293aee252aee3ca660c12b399a283cf808bb01b39be388b` |

The file is kept exactly as downloaded. A test checks its hash, so a changed or replaced copy fails the build instead of being used without anyone noticing.

## dbip-country-lite.bin.gz

The country of an IP address, for the Owner's new-country alert (LOG-3, T24). The server reads it into memory at startup and looks addresses up there: it never calls db-ip.com, and no address leaves the server (`src/server/security/geo.ts`).

| | |
|---|---|
| **What** | DB-IP's free "IP to Country Lite" data, made compact by `pnpm geo:update` (`scripts/geo-update.ts`): IPv4 ranges whole, IPv6 ranges by their first 64 bits, neighbouring ranges of one country merged |
| **From** | `dbip-country-lite-2026-12.csv.gz` from [db-ip.com/db/download/ip-to-country-lite](https://db-ip.com/db/download/ip-to-country-lite), 4,507,360 bytes, SHA-256 `903c1c7f052b5a42683c5b81190b4017a1f6356de6950fe7ef6218960684792d`, 711,243 ranges |
| **Licence** | [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). The credit "IP Geolocation by DB-IP", linked to [db-ip.com](https://db-ip.com), goes wherever a country is shown: the new-country email, the legal pages (T29) and this file. |
| **Downloaded** | 2026-12-11, with the owner's approval (T24) |
| **Size** | 2,207,314 bytes: 366,769 IPv4 and 344,531 IPv6 ranges, 251 countries |
| **SHA-256** | `4ad8731976ba49b6b6171cc84fa46148eb4be7334410d5d374d2d292ea633085` |

IP Geolocation by DB-IP (https://db-ip.com).

**Refreshing it, every three months:** download the latest month's CSV, run `pnpm geo:update <file>`, and update the rows above and the hash in `src/server/security/geo.test.ts` in one pull request. A test checks the hash, so a changed copy fails the build instead of being used without anyone noticing.

## fonts/NotoSans-Regular.ttf and fonts/NotoSans-Bold.ttf

The letters in the PDFs of quotes and invoices (SPEC-sales §9, T44). A PDF/A file has to hold its own fonts, and PDFKit puts in the letters a document uses (`src/server/modules/sales/pdf/document-pdf.ts`). The pages have their own web version of Noto Sans.

| | |
|---|---|
| **What** | Noto Sans, Regular and Bold, unhinted: Latin, Greek and Cyrillic letters |
| **From** | The Noto project's GitHub, [notofonts/notofonts.github.io](https://github.com/notofonts/notofonts.github.io/tree/5b8d3fe826672e27798b74bb5216d58eb9cb554a/fonts/NotoSans/unhinted/ttf), at commit `5b8d3fe826672e27798b74bb5216d58eb9cb554a` |
| **Licence** | SIL Open Font License 1.1, copyright 2022 The Noto Project Authors. The full text is in [fonts/NotoSans-OFL.txt](fonts/NotoSans-OFL.txt). It allows the fonts inside documents, and asks nothing of the documents. |
| **Downloaded** | 2026-12-24, with the owner's approval (SPEC-sales §15) |
| **Size** | 431,364 bytes (Regular) and 432,376 bytes (Bold) |
| **SHA-256** | Regular `f3961a9cde016d41a4879aecda1474d3a36d6bf54fa0e4643de029cc2248b0e8`<br>Bold `87cb2d84472a7d66da659ee47b6cdb9552326e8c128245231f191b6ac72529d9` |

Both are kept exactly as downloaded, and a test checks their hashes. The letters they have are also listed in `src/shared/sales/printable.ts`, so the form can say what a PDF can't show without loading a font. Another test compares that list with the files, so replacing them means updating both.

## demo-receipts/

Four photos of receipts for the demo companies' expenses (SPEC-finance §16, T50): `beslagsboden.jpg`, `macken.jpg`, `schraubenhaus.jpg` and `tankstelle.jpg`. `pnpm db:seed` stores them like any other receipt, encrypted.

They were drawn for this project on 2026-12-26, so there's no licence to follow. The shops, addresses and purchases are made up, and each one says at the bottom that it's a sample receipt. The seed makes the demo receipts that are PDFs itself.
