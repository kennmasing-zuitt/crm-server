import type { MutationResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { CreateAccountArgs } from '../dto/users.zod.js';
import { createAccount as run } from '../service/admin/create.js';

export const createAccount: MutationResolvers['createAccount'] = (_parent, args, ctx) =>
  run(ctx, parse(CreateAccountArgs, args).input);
