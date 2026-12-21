// Zod checks whether it may compile parsers with `new Function`. The CSP forbids eval (HDR-2), and
// the browser reports even the caught attempt, so the browser build never tries. main.tsx imports
// this first: modules build their schemas as they load (the notification types, from T26, load
// with the app shell), so the setting must come before any of them.
import { config } from 'zod';

config({ jitless: true });
