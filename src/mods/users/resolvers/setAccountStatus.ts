import type { MutationResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { SetAccountStatusArgs } from '../dto/users.zod.js';
import { setAccountStatus as run } from '../service/admin/setStatus.js';

export const setAccountStatus: MutationResolvers['setAccountStatus'] = (_parent, args, ctx) =>
  run(ctx, parse(SetAccountStatusArgs, args));
