// Zod as the browser gets it: vite.config.ts puts this in the place of the package. Zod checks
// whether it may compile parsers with `new Function`. The CSP forbids eval (HDR-2), and the browser
// reports even the caught attempt, so the browser build never tries. This way the setting comes
// before any schema is made, and Zod is only loaded with the first page that needs it.
import { config } from 'zod';

export * from 'zod';

config({ jitless: true });
