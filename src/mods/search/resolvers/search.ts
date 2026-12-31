import type { QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { SearchArgs } from '../dto/search.zod.js';

export const search: QueryResolvers['search'] = (_parent, args, ctx) => {
  const { q, types, first } = parse(SearchArgs, args);
  return ctx.search(q, types, first);
};
