// Export and deletion (SPEC-privacy §5–§7, T28), shared by the browser and the server so both check
// the same shapes. The server has the final say (INP-1).
import { z } from 'zod';

const language = z.enum(['en', 'sv', 'de', 'ar']);

/**
 * An export: the whole company, one member by their membership's ID (the ID the members page uses),
 * or one customer (T32). `language` is the Owner's, for the README.
 */
export const exportBody = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('company'), language }).strict(),
  z.object({ scope: z.literal('member'), memberId: z.uuid(), language }).strict(),
  z.object({ scope: z.literal('customer'), customerId: z.uuid(), language }).strict(),
]);
export type ExportRequest = z.infer<typeof exportBody>;

/** Deleting a member: their email, typed by the Owner to confirm (§6, step 4). */
export const eraseMemberBody = z.object({ email: z.string().max(254) }).strict();

/** Deleting a customer: their name, typed by the Owner to confirm (SPEC-customers §7). */
export const eraseCustomerBody = z.object({ name: z.string().max(200) }).strict();

/**
 * Whether a typed name is the customer's. Capitals, extra spaces and how an accent was typed don't
 * matter: it's there to stop a slip, not to test spelling.
 */
export function sameName(typed: string, name: string): boolean {
  const plainly = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  return plainly(typed) === plainly(name);
}

/**
 * Deleting the company: the workspace address, typed to confirm, and the ticked "I've downloaded the
 * export, or I don't need it" (§7, steps 2 and 3).
 */
export const deleteCompanyBody = z
  .object({ workspace: z.string().max(40), exported: z.literal(true) })
  .strict();

/**
 * Every table a deletion can touch, so the page can name each in the person's language. A module
 * that brings a table adds it here and to the page's labels.
 */
export const personalTables = [
  'users',
  'accounts',
  'two_factors',
  'sessions',
  'memberships',
  'known_devices',
  'owner_countries',
  'password_reset_tokens',
  'invitations',
  'signup_requests',
  'verifications',
  'notifications',
  'customers',
  'customer_tags',
  'customer_notes',
  'staff_profiles',
  'leave_requests',
  'leave_adjustments',
  'projects',
  'project_members',
  'tasks',
  'task_comments',
  'quotes',
  'invoices',
  'appointments',
  'appointment_people',
  'expenses',
  'security_events',
] as const;
export type PersonalTable = (typeof personalTables)[number];

/** Why a record stays after its person is deleted. */
export const keptReasons = [
  'security-log',
  'accepted-quotes',
  'issued-invoices',
  'approved-expenses',
] as const;
export type KeptBecause = (typeof keptReasons)[number];

/** What deleting a person does to one table (§4). `rows` is how many of its rows are theirs. */
export type Outcome =
  | { readonly table: PersonalTable; readonly action: 'deleted'; readonly rows: number }
  /**
   * The records stay, without the link to the person. Text the company wrote in them stays as it is:
   * for a customer's projects, the deletion page says so (SPEC-tasks §9).
   */
  | { readonly table: PersonalTable; readonly action: 'anonymised'; readonly rows: number }
  /**
   * The records stay, as the law or a security rule requires, until `until`. What's written in them
   * doesn't change: `why` says what happens to the link to the person.
   */
  | {
      readonly table: PersonalTable;
      readonly action: 'kept';
      readonly rows: number;
      /** The day (YYYY-MM-DD, UTC) the last of them goes. */
      readonly until: string;
      readonly why: KeptBecause;
    };

/** What the deletion page shows before the Owner confirms (§6, step 2), whoever it is. */
export interface PersonErasurePreview {
  readonly name: string;
  readonly outcomes: readonly Outcome[];
}

/** Someone's expenses that wait for approval, and approved ones they weren't paid back for. */
export interface UnsettledExpenses {
  readonly waiting: number;
  readonly toPayBack: number;
}

/** For a member. The page asks the Owner to settle what's open with them first (SPEC-finance §10). */
export interface ErasurePreview extends PersonErasurePreview {
  readonly email: string;
  readonly expenses: UnsettledExpenses;
}

/** How many of the projects linked to a customer the deletion page lists. */
export const maxLinkedProjects = 50;

/** The first of those projects by name, and how many there are in all. */
export interface LinkedProjects {
  readonly items: readonly { readonly id: string; readonly name: string }[];
  readonly total: number;
}

/**
 * For a customer, who is confirmed by name: many have no email. Their projects stay, with whatever
 * the text in them says about the customer, so the page lists them first (SPEC-tasks §9).
 */
export interface CustomerErasurePreview extends PersonErasurePreview {
  readonly projects: LinkedProjects;
}

/** The answer to a person's deletion, for "<name> was deleted". */
export interface ErasureDone {
  readonly name: string;
}
