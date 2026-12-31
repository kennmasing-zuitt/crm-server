import type { MutationResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { ChangePasswordArgs } from '../dto/auth.zod.js';
import { changePassword as run } from '../service/changePassword.js';

export const changePassword: MutationResolvers['changePassword'] = (_parent, args, ctx) =>
  run(ctx, parse(ChangePasswordArgs, args).input);
