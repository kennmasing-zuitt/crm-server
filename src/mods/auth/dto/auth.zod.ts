import { z } from 'zod';

import { text } from '../../../shared/validation/fields.js';
import { SECURITY_BOUNDS } from '../db/securitySettings.model.js';

// Passwords are never trimmed or normalised here: the policy and the hash do NFKC themselves.
// The upper bound only keeps a huge body away from the password hash.
const password = z.string().min(1).max(1024);

/** "123 456" as typed from an authenticator app -> "123456". Format is checked on verify. */
const code = z.preprocess(
  (v) => (typeof v === 'string' ? v.replace(/\s+/g, '') : v),
  z.string().min(1).max(12),
);

const signInEmail = z.preprocess((v) => (typeof v === 'string' ? v.toLowerCase() : v), text(254));

export const SignInArgs = z.object({ input: z.object({ email: signInEmail, password }) });

export const SetNewPasswordArgs = z.object({ newPassword: password });

export const CodeArgs = z.object({ code });

export const ChangePasswordArgs = z.object({
  input: z.object({ currentPassword: password, newPassword: password }),
});

const bound = (key: keyof typeof SECURITY_BOUNDS) =>
  z.number().int().min(SECURITY_BOUNDS[key].min).max(SECURITY_BOUNDS[key].max);

/** A step-up code: optional in the schema; the service answers STEP_UP_REQUIRED without it. */
export const stepUpCode = z.preprocess(
  (v) => (typeof v === 'string' ? v.replace(/\s+/g, '') || undefined : (v ?? undefined)),
  z.string().max(12).optional(),
);

export const UpdateSecuritySettingsArgs = z.object({
  input: z.object({
    idleMinutes: bound('idleMinutes'),
    lockoutThreshold: bound('lockoutThreshold'),
    lockoutMinutes: bound('lockoutMinutes'),
  }),
  expectedVersion: z.number().int().min(0),
  stepUpCode,
});
