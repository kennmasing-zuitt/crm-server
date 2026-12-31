import type { MutationResolvers } from '../../../generated/graphql.js';
import { beginTotpEnrolment as run } from '../service/totp.js';

export const beginTotpEnrolment: MutationResolvers['beginTotpEnrolment'] = (_parent, _args, ctx) =>
  run(ctx);
