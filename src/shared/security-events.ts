// Every security event's name (LOG-1), shared by the server, which logs and stores them, and the
// Owner's security log page, which names them (SPEC-identity §11, T24).

/** Every security event, in the order the modules added them. */
export const securityEventNames = [
  'rate_limit_exceeded',
  'rate_limit_store_unavailable',
  'csrf_rejected',
  'origin_rejected',
  // Repeated rejected input from one IP (LOG-1, T24)
  'validation_failed_repeatedly',
  // Company sign-up (SPEC-identity §6, T18)
  'signup_requested',
  'signup_blocked',
  'signup_completed',
  'signup_link_invalid',
  // Sign-in and sessions (SPEC-identity §7, T19)
  'login_succeeded',
  'login_failed',
  'login_throttled',
  'logout',
  'session_refused',
  'workspace_reminder_requested',
  // Two-factor authentication and re-authentication (SPEC-identity §8, T20)
  'two_factor_challenged',
  'two_factor_failed',
  'two_factor_locked',
  'two_factor_enabled',
  'reauthenticated',
  'reauth_failed',
  'reauth_required',
  'backup_codes_regenerated',
  // Permissions (SPEC-identity §10, from T21)
  'access_denied',
  // Invitations and members (SPEC-identity §9, T21)
  'invitation_sent',
  'invitation_resent',
  'invitation_revoked',
  'invitation_accepted',
  'invitation_link_invalid',
  'role_changed',
  'member_disabled',
  'member_enabled',
  // Resetting a member's lost 2FA (SPEC-identity "T23: design")
  'two_factor_reset',
  // Password reset (SPEC-identity §9, T22)
  'password_reset_requested',
  'password_reset_completed',
  'password_reset_link_invalid',
  // Security alerts sent by email (LOG-3, SPEC-identity "T24: design")
  'alert_sent',
  // The company profile (SPEC-company §9.3, T27): which fields changed, never their values
  'company_updated',
  'company_bank_details_changed',
  'company_country_changed',
  'company_logo_changed',
  'company_logo_rejected',
  // Export and deletion (SPEC-privacy §5–§7, T28): the scope and whom, never what was in it
  'privacy_exported',
  'privacy_person_deleted',
  // A customer (SPEC-customers §7, T32): their former ID, never their name
  'privacy_customer_deleted',
  'privacy_company_deleted',
  // An employee's profile (SPEC-staff §14, T34): which fields an Owner changed, never their values
  'staff_profile_updated',
  // Someone else's comment on a task (SPEC-tasks §14, T41): whose it was, never what it said
  'task_comment_removed',
  // An invoice (SPEC-sales §17, T43): who issued one and when, no amount and no name
  'invoice_issued',
  // Its payment and its cancellation (SPEC-sales §6, T45): on which document, by its random ID
  'invoice_paid',
  'invoice_unpaid',
  'invoice_cancelled',
  'invoice_repaid',
  'invoice_repayment_undone',
  // A quote's or an invoice's PDF whose file isn't the one that was made (SPEC-sales §17, T44)
  'document_file_refused',
  // Expenses (SPEC-finance §15, T50): on which one, by its random ID, with no amount and no name
  'expense_approved',
  'expense_rejected',
  'expense_cancelled',
  'expense_repaid',
  'expense_repayment_undone',
  // A file refused as a receipt: which check it failed, never its name
  'receipt_rejected',
  // The daily job's route called without its token (SPEC-privacy §11, T30). No company's event.
  'job_trigger_refused',
  // Demo companies (SPEC-website §9.3, T24d): one started, one refused and by which limit, and one
  // deleted when its two hours were over
  'demo_started',
  'demo_refused',
  'demo_deleted',
] as const;

export type SecurityEvent = (typeof securityEventNames)[number];

/** How an event ended. */
export type SecurityOutcome = 'succeeded' | 'blocked' | 'failed';
