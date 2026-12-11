// Sign-in and sessions (SPEC-identity §7), shared by the browser and the server so both check the
// same limits. The server has the final say (INP-1).
import { z } from 'zod';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const language = z.enum(['en', 'sv', 'de', 'ar']);

/** The workspace in a URL, exactly as stored: lowercase. Anything else can't match one. */
export const workspaceParams = z.object({ workspace: z.string().min(3).max(40) }).strict();

/**
 * The token from an invitation link, for someone who already has an account: signing in through
 * it adds the membership (SPEC-identity §9, T21).
 */
const invitation = z.string().min(1).max(100).optional();

export const signInBody = z
  .object({
    email,
    /** Up to 128 characters, as the password policy allows (AUTH-3). */
    password: z.string().min(1).max(128),
    /** The language of any email this sign-in triggers: the one the page was shown in. */
    language,
    invitation,
  })
  .strict();

export const workspaceReminderBody = z.object({ email, language }).strict();

/** A code from an authenticator app: 6 digits, which people may type with a space in the middle. */
export const totpCode = z
  .string()
  .max(20)
  .transform((typed) => typed.replace(/\s/g, ''))
  .pipe(z.string().regex(/^\d{6}$/));

/** A backup code as typed: the server matches it without case, spaces or the dash. */
export const backupCode = z.string().trim().min(1).max(32);

/** The second step of sign-in, and re-authentication (SPEC-identity §8): either kind of code. */
export const twoFactorCodeBody = z.discriminatedUnion('method', [
  z.object({ method: z.literal('totp'), code: totpCode }).strict(),
  z.object({ method: z.literal('backup-code'), code: backupCode }).strict(),
]);
export type TwoFactorCodeBody = z.input<typeof twoFactorCodeBody>;

/** The code step of sign-in: a code, and the invitation token when joining through a link. */
export const signInCodeBody = z.discriminatedUnion('method', [
  z.object({ method: z.literal('totp'), code: totpCode, invitation }).strict(),
  z.object({ method: z.literal('backup-code'), code: backupCode, invitation }).strict(),
]);

/** The first code from the app, which turns 2FA on. */
export const setupConfirmBody = z.object({ code: totpCode }).strict();

export type SessionRole = 'owner' | 'manager' | 'employee';

/** What the browser learns about its own session: never the token or the session ID. */
export interface SessionInfo {
  user: { id: string; name: string; email: string };
  role: SessionRole;
  workspace: { slug: string; name: string; country: 'SE' | 'DE' };
  /** False until 2FA is set up: until then, only the setup routes answer (§8). */
  twoFactorEnabled: boolean;
}

/** The password was right and the person has 2FA on: the code comes next. */
export interface SecondStepNeeded {
  next: 'two-factor';
}

/** What signing in with a password answers. */
export type SignInResult = SessionInfo | SecondStepNeeded;

/** The start of 2FA setup: what the QR code holds, and the key as text. */
export interface TwoFactorSetupInfo {
  uri: string;
  secret: string;
}

/** New backup codes, shown once. */
export interface BackupCodesInfo {
  backupCodes: string[];
}

/** Step 1: the workspace's name, so the login page can show it. */
export interface WorkspaceInfo {
  slug: string;
  name: string;
}
