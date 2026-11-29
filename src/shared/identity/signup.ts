// The company sign-up form (SPEC-identity §6), shared by the browser and the server so both check
// the same limits. The server also checks the workspace address against existing companies and the
// password against the policy, and has the final say (INP-1).
import { z } from 'zod';

/** Unicode's control characters (Cc), such as line breaks and NUL. */
const controlCharacter = /\p{Cc}/u;

/** Letters, digits, spaces and punctuation, but no control characters. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !controlCharacter.test(value));

export const signupRequestBody = z
  .object({
    companyName: text(100),
    /** Checked by the workspace-address rules after it's trimmed and lowercased. */
    workspace: z.string().max(64),
    country: z.enum(['SE', 'DE']),
    name: text(100),
    email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
    /** The policy (12–128 characters and more) is checked separately; this only caps the size. */
    password: z.string().min(1).max(1024),
    /** The language the emails are written in: the one the form was shown in. */
    language: z.enum(['en', 'sv', 'de', 'ar']),
    /** A field people never see. Bots fill it in (honeypot, §6). */
    website: z.string().max(200),
    /** From GET /api/signup/form: when the form was handed out, signed. */
    formToken: z.string().max(200),
  })
  .strict();

export const signupVerifyBody = z.object({ token: z.string().min(1).max(100) }).strict();

/** What the workspace check answers. `look-alike` means too close to an existing workspace. */
export type WorkspaceStatus = 'free' | 'taken' | 'look-alike' | 'format' | 'reserved';
