// What the security log page (T24) needs to show an event in plain words: the groups its event
// filter lists them in, and the time window a pair of local dates covers. The browser's name comes
// from src/shared/user-agent.ts, which the alert emails use too.
import type { SecurityEvent } from '../../../shared/security-events.ts';

/** The event filter's groups, in the order the page lists them. Every event is in exactly one. */
export const eventGroups = {
  signIn: [
    'login_succeeded',
    'login_failed',
    'login_throttled',
    'logout',
    'session_refused',
    'workspace_reminder_requested',
  ],
  twoFactor: [
    'two_factor_challenged',
    'two_factor_failed',
    'two_factor_locked',
    'two_factor_enabled',
    'two_factor_reset',
    'backup_codes_regenerated',
    'reauthenticated',
    'reauth_failed',
    'reauth_required',
  ],
  members: [
    'invitation_sent',
    'invitation_resent',
    'invitation_revoked',
    'invitation_accepted',
    'invitation_link_invalid',
    'role_changed',
    'member_disabled',
    'member_enabled',
    'staff_profile_updated',
    'access_denied',
  ],
  passwords: [
    'password_reset_requested',
    'password_reset_completed',
    'password_reset_link_invalid',
  ],
  protection: [
    'rate_limit_exceeded',
    'rate_limit_store_unavailable',
    'csrf_rejected',
    'origin_rejected',
    'validation_failed_repeatedly',
    'job_trigger_refused',
    'demo_started',
    'demo_refused',
    'demo_deleted',
  ],
  company: [
    'company_updated',
    'company_bank_details_changed',
    'company_country_changed',
    'company_logo_changed',
    'company_logo_rejected',
  ],
  privacy: [
    'privacy_exported',
    'privacy_person_deleted',
    'privacy_customer_deleted',
    'privacy_company_deleted',
  ],
  tasks: ['task_comment_removed'],
  invoices: [
    'invoice_issued',
    'invoice_paid',
    'invoice_unpaid',
    'invoice_cancelled',
    'invoice_repaid',
    'invoice_repayment_undone',
    'document_file_refused',
  ],
  expenses: [
    'expense_approved',
    'expense_rejected',
    'expense_cancelled',
    'expense_repaid',
    'expense_repayment_undone',
    'receipt_rejected',
  ],
  signup: ['signup_requested', 'signup_blocked', 'signup_completed', 'signup_link_invalid'],
  alerts: ['alert_sent'],
} as const satisfies Record<string, readonly SecurityEvent[]>;

export type EventGroup = keyof typeof eventGroups;

/** How someone signed in or confirmed a code, as the `method` detail says. */
export const signInMethods = [
  'password',
  'totp',
  'backup-code',
  'invitation-link',
  'signup-link',
] as const;
export type SignInMethod = (typeof signInMethods)[number];

/** The alerts an Owner can see in the log. The operator's own alerts have no company. */
export const alertKinds = [
  'owner-change',
  'two-factor-locked',
  'new-sign-in',
  'bank-details',
  'company-export',
  'company-deleted',
] as const;
export type AlertKind = (typeof alertKinds)[number];

/** What an export covered, as the `scope` detail says. */
export const exportScopes = ['company', 'member', 'customer'] as const;
export type ExportScopeName = (typeof exportScopes)[number];

/** Local midnight at the start of a `YYYY-MM-DD` day, plus `days`. */
function localDay(date: string, days = 0): Date {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return new Date(year, month - 1, day + days);
}

/**
 * The instants the API takes for the dates the Owner picked, in their own time zone: from the
 * start of the first day up to the end of the last. Empty fields are left out.
 */
export function windowOf(from: string, to: string): { from?: string; to?: string } {
  return {
    ...(from === '' ? {} : { from: localDay(from).toISOString() }),
    ...(to === '' ? {} : { to: localDay(to, 1).toISOString() }),
  };
}
