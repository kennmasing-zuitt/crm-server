import type { MutationResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { SetNewPasswordArgs } from '../dto/auth.zod.js';
import { setNewPassword as run } from '../service/setNewPassword.js';

export const setNewPassword: MutationResolvers['setNewPassword'] = (_parent, args, ctx) =>
  run(ctx, parse(SetNewPasswordArgs, args).newPassword);
