# Data files

Files the server reads at startup. They're never served to the browser: only `dist/client` is (SEC-4).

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
