import { z } from 'zod';

import {
  email,
  objectId,
  optionalEmail,
  optionalText,
  page,
  pageSize,
  personName,
  text,
} from '../../../shared/validation/fields.js';
import { ROLE_KEYS } from '../../roles/index.js';
import { ACCOUNT_STATUSES } from '../db/user.model.js';
import { ACCOUNT_LIMITS } from './limits.js';

// GraphQL sends null for an omitted optional input; every optional here accepts it.
const absent = (value: unknown) => value ?? undefined;
const reason = text(ACCOUNT_LIMITS.reason);
const team = optionalText(ACCOUNT_LIMITS.team);
/** "123 456" -> "123456"; empty -> undefined (the service answers STEP_UP_REQUIRED). */
const stepUpCode = z.preprocess(
  (v) => (typeof v === 'string' ? v.replace(/\s+/g, '') || undefined : (v ?? undefined)),
  z.string().max(12).optional(),
);

export const AccountsArgs = z.object({
  filter: z.preprocess(
    (value) => value ?? {},
    z.object({
      search: optionalText(ACCOUNT_LIMITS.search),
      roleKey: z.preprocess(absent, z.enum(ROLE_KEYS).optional()),
      status: z.preprocess(absent, z.enum(ACCOUNT_STATUSES).optional()),
    }),
  ),
  page,
  pageSize: pageSize(20),
});

export const AccountIdArgs = z.object({ id: objectId });

export const CreateAccountArgs = z.object({
  input: z.object({ email, name: personName, roleKey: z.enum(ROLE_KEYS), team }),
  stepUpCode,
});

export const UpdateAccountArgs = z.object({
  id: objectId,
  input: z.object({
    email: optionalEmail,
    name: z.preprocess(absent, personName.optional()),
    team,
  }),
});

export const ChangeAccountRoleArgs = z.object({
  id: objectId,
  roleKey: z.enum(ROLE_KEYS),
  team,
  stepUpCode,
});

export const SetAccountStatusArgs = z.object({
  id: objectId,
  status: z.enum(ACCOUNT_STATUSES),
  reason,
});

export const ResetTotpArgs = z.object({ id: objectId, reason, stepUpCode });

export type AccountsInput = z.infer<typeof AccountsArgs>;
export type CreateAccountArgsData = z.infer<typeof CreateAccountArgs>;
export type UpdateAccountInput = z.infer<typeof UpdateAccountArgs>['input'];
export type ChangeAccountRoleInput = z.infer<typeof ChangeAccountRoleArgs>;
export type SetAccountStatusInput = z.infer<typeof SetAccountStatusArgs>;
export type ResetTotpInput = z.infer<typeof ResetTotpArgs>;
