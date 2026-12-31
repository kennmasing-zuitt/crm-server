import type { QueryResolvers } from '../../../generated/graphql.js';
import { authState as state } from '../service/me.js';

export const authState: QueryResolvers['authState'] = (_parent, _args, ctx) => state(ctx);
