import type { MutationResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { CodeArgs } from '../dto/auth.zod.js';
import { confirmTotpEnrolment as run } from '../service/totp.js';

export const confirmTotpEnrolment: MutationResolvers['confirmTotpEnrolment'] = (
  _parent,
  args,
  ctx,
) => run(ctx, parse(CodeArgs, args).code);
