// The demo company (SPEC-website §9, T24d): what the /demo page sends and what a demo is limited to.
// Shared by the browser and the server, which has the final say (INP-1).
import { z } from 'zod';

/** `POST /api/demo`. The answer is a SessionInfo: whoever started it is signed in as its Owner. */
export const demoBody = z.object({ country: z.enum(['SE', 'DE']) }).strict();
export type DemoBody = z.infer<typeof demoBody>;

const minute = 60_000;

/** A demo company is deleted this long after it was started, and its session ends then too. */
export const demoLifetimeMs = 120 * minute;

/** Files someone can add to a demo company while it exists, and how big one may be. */
export const demoUploads = { max: 10, maxBytes: 2 * 1024 * 1024 } as const;

/** When a demo company started at `createdAt` ends. */
export const demoEnd = (createdAt: Date): Date => new Date(createdAt.getTime() + demoLifetimeMs);
