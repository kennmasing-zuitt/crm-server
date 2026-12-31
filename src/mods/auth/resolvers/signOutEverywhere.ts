import type { MutationResolvers } from '../../../generated/graphql.js';
import { signOutEverywhere as run } from '../service/signOut.js';

export const signOutEverywhere: MutationResolvers['signOutEverywhere'] = (_parent, _args, ctx) =>
  run(ctx);
