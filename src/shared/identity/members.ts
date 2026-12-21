// Members and invitations (SPEC-identity §9, "T21: design and threat model"), shared by the browser
// and the server so both check the same limits. The server has the final say (INP-1).
import { z } from 'zod';
import type { SessionRole } from './session.ts';

const roles = ['owner', 'manager', 'employee'] as const satisfies readonly SessionRole[];
const role = z.enum(roles);
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const language = z.enum(['en', 'sv', 'de', 'ar']);
const workspace = z.string().min(3).max(40);

/** Unicode's control characters (Cc), such as line breaks and NUL. */
const controlCharacter = /\p{Cc}/u;

/** A link token: 32 random bytes in base64url are 43 characters. */
const token = z.string().min(1).max(100);

/** A member or invitation, by its ID, in the workspace from the URL. */
export const memberParams = z.object({ workspace, id: z.uuid() }).strict();

export const inviteBody = z
  .object({
    email,
    role,
    /** The language of the invitation email: the one the Owner is using. */
    language,
  })
  .strict();

export const roleChangeBody = z.object({ role }).strict();

export const statusChangeBody = z.object({ status: z.enum(['active', 'disabled']) }).strict();

/** Resetting a member's lost 2FA (T23): the language of the email that tells them. */
export const twoFactorResetBody = z.object({ language }).strict();

export const invitationLookupBody = z.object({ token }).strict();

/** A new person accepting: their name and a password (AUTH-3 is checked on the server). */
export const acceptInvitationBody = z
  .object({
    token,
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine((value) => !controlCharacter.test(value)),
    /** The policy (12–128 characters and more) is checked separately; this only caps the size. */
    password: z.string().min(1).max(1024),
  })
  .strict();

export type MemberStatus = 'active' | 'disabled';

export interface MemberInfo {
  /** The membership's ID: the one the role and status routes take. */
  id: string;
  userId: string;
  name: string;
  email: string;
  role: SessionRole;
  status: MemberStatus;
  twoFactorEnabled: boolean;
  /** ISO 8601. */
  joinedAt: string;
}

export interface PendingInvitation {
  id: string;
  email: string;
  role: SessionRole;
  /** The inviter's name; null once they've been deleted (SPEC-privacy §6). */
  invitedBy: string | null;
  /** ISO 8601. */
  expiresAt: string;
  expired: boolean;
}

/** The members page: everyone in the company, and the invitations not used or revoked yet. */
export interface MembersInfo {
  members: MemberInfo[];
  invitations: PendingInvitation[];
}

/** What the invitation link shows before anything is accepted. */
export interface InvitationInfo {
  company: { slug: string; name: string };
  role: SessionRole;
  email: string;
  /** The inviter's name; null once they've been deleted (SPEC-privacy §6). */
  invitedBy: string | null;
  /**
   * Whether this email already has an account. An account belongs to one company (T23a), so then
   * the invitation can't be used, and the page asks for one to another address.
   */
  account: 'new' | 'existing';
}

/** A new person has joined and is signed in: 2FA setup comes next. */
export interface InvitationAccepted {
  workspace: string;
  companyName: string;
}
