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
  input: z.object({ email, name: personName, roleKey: z.enum(ROLE_KEYS) }),
});

export const UpdateAccountArgs = z.object({
  id: objectId,
  input: z.object({
    email: optionalEmail,
    name: z.preprocess(absent, personName.optional()),
  }),
});

export const SetAccountStatusArgs = z.object({
  id: objectId,
  status: z.enum(ACCOUNT_STATUSES),
  reason,
});

export const ResetAuthenticatorArgs = z.object({ id: objectId, reason });

export type AccountsInput = z.infer<typeof AccountsArgs>;
export type CreateAccountInput = z.infer<typeof CreateAccountArgs>['input'];
export type UpdateAccountInput = z.infer<typeof UpdateAccountArgs>['input'];
export type SetAccountStatusInput = z.infer<typeof SetAccountStatusArgs>;
export type ResetAuthenticatorInput = z.infer<typeof ResetAuthenticatorArgs>;
