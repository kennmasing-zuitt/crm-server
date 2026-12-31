import type { MutationResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { AccountIdArgs } from '../dto/users.zod.js';
import { issueTemporaryPassword as run } from '../service/admin/tempPassword.js';

export const issueTemporaryPassword: MutationResolvers['issueTemporaryPassword'] = (
  _parent,
  args,
  ctx,
) => run(ctx, parse(AccountIdArgs, args).id);
