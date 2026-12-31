/**
 * Every value of errors[].extensions.code. The client switches on these, never on messages.
 * Frozen at slice 0 (plan C section 3 + SYNTHESIS grafts): writers add none. Exported to
 * contract/errors.json by `npm run gen`.
 */
export const ERROR_CODES = [
  // Common (every module)
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'VERSION_CONFLICT',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'NOT_IMPLEMENTED',
  'CONFLICT',
  // auth
  'INVALID_CREDENTIALS',
  'ACCOUNT_LOCKED',
  'ACCOUNT_DISABLED',
  'TEMP_PASSWORD_EXPIRED',
  'WEAK_PASSWORD',
  'INVALID_TOTP_CODE',
  'TOTP_LOCKED',
  'WRONG_STAGE',
  // Fresh TOTP needed: admin-kind account create/promote, admin 2FA reset, security settings (graft 4)
  'STEP_UP_REQUIRED',
  // users (rank rule, graft 3)
  'EMAIL_TAKEN',
  'CANNOT_MODIFY_SELF',
  'LAST_SUPER_ADMIN',
  // contacts
  'CONTACT_EMAIL_TAKEN',
  // companies
  'COMPANY_NAME_TAKEN',
  // deals
  'LOST_REASON_REQUIRED',
  'OWNER_NOT_ELIGIBLE',
  // activities
  'LINK_REQUIRED',
  'TASK_STATE',
  // segments
  'SEGMENT_RULE_INVALID',
  'SEGMENT_IN_USE',
  // campaigns
  'CAMPAIGN_STATE',
  'SEGMENT_EMPTY',
  // tickets
  'TICKET_STATE',
  'AGENT_NOT_ELIGIBLE',
  'CSAT_TOKEN_INVALID',
  'CSAT_ALREADY_SUBMITTED',
  // ai
  'AI_UNAVAILABLE',
  'AI_KEY_REJECTED',
  'AI_PROVIDER_ERROR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
