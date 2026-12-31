import type { MutationResolvers } from '../../../generated/graphql.js';
import { signOut as run } from '../service/signOut.js';

export const signOut: MutationResolvers['signOut'] = (_parent, _args, ctx) => run(ctx);
