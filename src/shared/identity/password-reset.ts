// Password reset (SPEC-identity §9, "T22: design and threat model"), shared by the browser and the
// server so both check the same limits. The server has the final say (INP-1).
import { z } from 'zod';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const language = z.enum(['en', 'sv', 'de', 'ar']);

/** A link token: 32 random bytes in base64url are 43 characters. */
const token = z.string().min(1).max(100);

/** "Forgot your password?": the email, and the language of the email with the link. */
export const passwordResetRequestBody = z.object({ email, language }).strict();

export const passwordResetLookupBody = z.object({ token }).strict();

export const passwordResetCompleteBody = z
  .object({
    token,
    /** The policy (12–128 characters and more) is checked separately; this only caps the size. */
    password: z.string().min(1).max(1024),
    /** The language of the email saying the password changed: the one the page is shown in. */
    language,
  })
  .strict();

/** Whose password the link changes, so the page can show it and password managers can use it. */
export interface PasswordResetInfo {
  email: string;
}

/**
 * The password is changed and every session has ended: where the person can sign in again. An
 * account belongs to one company (T23a), so that's its workspace, or none if they're switched off.
 */
export interface PasswordResetDone {
  workspace: { slug: string; name: string } | null;
}
