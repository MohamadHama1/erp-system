// Sign-in and sessions (SPEC-identity §7), shared by the browser and the server so both check the
// same limits. The server has the final say (INP-1).
import { z } from 'zod';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const language = z.enum(['en', 'sv', 'de', 'ar']);

/** The workspace in a URL, exactly as stored: lowercase. Anything else can't match one. */
export const workspaceParams = z.object({ workspace: z.string().min(3).max(40) }).strict();

export const signInBody = z
  .object({
    email,
    /** Up to 128 characters, as the password policy allows (AUTH-3). */
    password: z.string().min(1).max(128),
    /** The language of any email this sign-in triggers: the one the page was shown in. */
    language,
  })
  .strict();

export const workspaceReminderBody = z.object({ email, language }).strict();

export type SessionRole = 'owner' | 'manager' | 'employee';

/** What the browser learns about its own session: never the token or the session ID. */
export interface SessionInfo {
  user: { id: string; name: string; email: string };
  role: SessionRole;
  workspace: { slug: string; name: string; country: 'SE' | 'DE' };
}

/** Step 1: the workspace's name, so the login page can show it. */
export interface WorkspaceInfo {
  slug: string;
  name: string;
}
