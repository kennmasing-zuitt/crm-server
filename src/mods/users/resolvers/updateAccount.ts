import type { MutationResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { UpdateAccountArgs } from '../dto/users.zod.js';
import { updateAccount as run } from '../service/admin/update.js';

export const updateAccount: MutationResolvers['updateAccount'] = (_parent, args, ctx) => {
  const { id, input } = parse(UpdateAccountArgs, args);
  return run(ctx, id, input);
};
