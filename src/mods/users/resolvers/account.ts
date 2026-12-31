import type { QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { AccountIdArgs } from '../dto/users.zod.js';
import { getAccount } from '../service/admin/load.js';

export const account: QueryResolvers['account'] = (_parent, args) =>
  getAccount(parse(AccountIdArgs, args).id);
