import type { MutationResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { AccountIdArgs } from '../dto/users.zod.js';
import { unlockAccount as run } from '../service/admin/unlock.js';

export const unlockAccount: MutationResolvers['unlockAccount'] = (_parent, args, ctx) =>
  run(ctx, parse(AccountIdArgs, args).id);
