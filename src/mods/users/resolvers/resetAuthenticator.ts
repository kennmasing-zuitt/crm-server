import type { MutationResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { ResetAuthenticatorArgs } from '../dto/users.zod.js';
import { resetAuthenticator as run } from '../service/admin/resetTotp.js';

export const resetAuthenticator: MutationResolvers['resetAuthenticator'] = (_parent, args, ctx) =>
  run(ctx, parse(ResetAuthenticatorArgs, args));
