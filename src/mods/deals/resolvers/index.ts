import type { MutationResolvers, QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import {
  CreateDealArgs,
  DealsArgs,
  IdArgs,
  MoveDealArgs,
  PipelineArgs,
  ReassignDealArgs,
  SetFollowUpArgs,
  UpdateDealArgs,
} from '../dto/deals.zod.js';
import { createDeal as create } from '../service/create.js';
import { clearFollowUp as clear, setFollowUp as setOn } from '../service/followUp.js';
import { moveDeal as move } from '../service/move.js';
import { pipeline as board } from '../service/pipeline.js';
import { getDeal, listDeals } from '../service/read.js';
import { reassignDeal as reassign } from '../service/reassign.js';
import { updateDeal as update } from '../service/update.js';

// Root resolvers only: parse the arguments (VALIDATION_ERROR with field paths), then the service.
// The guard has already checked @auth; scope lives in every repository query.

export const pipeline: QueryResolvers['pipeline'] = (_p, args, ctx) =>
  board(ctx, parse(PipelineArgs, args).scope);

export const deal: QueryResolvers['deal'] = (_p, args, ctx) => getDeal(ctx, parse(IdArgs, args).id);

export const deals: QueryResolvers['deals'] = (_p, args, ctx) => {
  const { filter, cursor, first } = parse(DealsArgs, args);
  return listDeals(ctx, filter, first, cursor);
};

export const createDeal: MutationResolvers['createDeal'] = (_p, args, ctx) =>
  create(ctx, parse(CreateDealArgs, args).input);

export const updateDeal: MutationResolvers['updateDeal'] = (_p, args, ctx) =>
  update(ctx, parse(UpdateDealArgs, args));

export const moveDeal: MutationResolvers['moveDeal'] = (_p, args, ctx) =>
  move(ctx, parse(MoveDealArgs, args));

export const setFollowUp: MutationResolvers['setFollowUp'] = (_p, args, ctx) =>
  setOn(ctx, parse(SetFollowUpArgs, args));

export const clearFollowUp: MutationResolvers['clearFollowUp'] = (_p, args, ctx) =>
  clear(ctx, parse(IdArgs, args).id);

export const reassignDeal: MutationResolvers['reassignDeal'] = (_p, args, ctx) =>
  reassign(ctx, parse(ReassignDealArgs, args));
