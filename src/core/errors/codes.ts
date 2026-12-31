/** Every value of errors[].extensions.code. The client switches on these, never on messages. */
export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'VERSION_CONFLICT',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'NOT_IMPLEMENTED',
  'INVALID_CREDENTIALS',
  'ACCOUNT_LOCKED',
  'ACCOUNT_DISABLED',
  'TEMP_PASSWORD_EXPIRED',
  'WEAK_PASSWORD',
  'INVALID_TOTP_CODE',
  'TOTP_LOCKED',
  'WRONG_STAGE',
  'EMAIL_TAKEN',
  'CANNOT_MODIFY_SELF',
  'LAST_SUPER_ADMIN',
  'CONFLICT',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
