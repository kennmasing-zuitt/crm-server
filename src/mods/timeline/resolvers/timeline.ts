import type { QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { TimelineArgs } from '../dto/entry.zod.js';
import { readTimeline } from '../service/timeline.js';

export const timeline: QueryResolvers['timeline'] = (_parent, args, ctx) => {
  const { ref, cursor, first } = parse(TimelineArgs, args);
  return readTimeline(ctx, ref, first, cursor);
};
