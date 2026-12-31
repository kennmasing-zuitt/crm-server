import type { QueryResolvers } from '../../../generated/graphql.js';
import { toMe } from '../service/me.js';

export const me: QueryResolvers['me'] = (_parent, _args, ctx) => toMe(ctx);
