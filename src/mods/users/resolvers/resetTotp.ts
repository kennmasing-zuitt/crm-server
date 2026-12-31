import type { MutationResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { ResetTotpArgs } from '../dto/users.zod.js';
import { resetTotp as run } from '../service/admin/resetTotp.js';

export const resetTotp: MutationResolvers['resetTotp'] = (_parent, args, ctx) =>
  run(ctx, parse(ResetTotpArgs, args));
