import type { MutationResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { ChangeAccountRoleArgs } from '../dto/users.zod.js';
import { changeAccountRole as run } from '../service/admin/role.js';

export const changeAccountRole: MutationResolvers['changeAccountRole'] = (_parent, args, ctx) =>
  run(ctx, parse(ChangeAccountRoleArgs, args));
