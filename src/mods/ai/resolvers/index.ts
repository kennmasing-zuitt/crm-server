import type { MutationResolvers, QueryResolvers } from '../../../generated/graphql.js';
import { activitiesPort } from '../../activities/index.js';
import { ticketsPort } from '../../tickets/index.js';
import { type AssistDeps, draftReply, summarizeRecord } from '../service/assist.js';
import { statusOf } from '../service/status.js';

const realDeps: AssistDeps = { activities: activitiesPort, tickets: ticketsPort };

/** Root resolvers over the given ports and adapters (tests pass fakes). */
export function aiResolvers(deps: AssistDeps = realDeps) {
  const query: Pick<QueryResolvers, 'aiStatus'> = {
    aiStatus: (_parent, _args, ctx) => statusOf(ctx.session?.id),
  };
  const mutation: Pick<MutationResolvers, 'draftReply' | 'summarizeRecord'> = {
    draftReply: (_parent, args, ctx) => draftReply(ctx, args, deps),
    summarizeRecord: (_parent, args, ctx) => summarizeRecord(ctx, args, deps),
  };
  return { Query: query, Mutation: mutation };
}
