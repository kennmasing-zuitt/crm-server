import type { QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { AccountsArgs } from '../dto/users.zod.js';
import { listAccounts } from '../service/admin/list.js';

export const accounts: QueryResolvers['accounts'] = (_parent, args) =>
  listAccounts(parse(AccountsArgs, args));
