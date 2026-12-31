import { z } from 'zod';

import { text } from '../../../shared/validation/fields.js';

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
