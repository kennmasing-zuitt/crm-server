import type { RequestContext } from '../../../core/module.js';
import type { MutationResolvers, QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { CreateArgs, IdArgs, SendArgs, UpdateArgs } from '../dto/campaigns.zod.js';
import {
  createCampaign,
  getCampaign,
  listCampaigns,
  updateCampaign,
} from '../service/campaigns.js';
import { sendCampaign } from '../service/send.js';

type Ctx = RequestContext;

export const campaignsQuery: Pick<QueryResolvers<Ctx>, 'campaigns' | 'campaign'> = {
  campaigns: (_p, _args, ctx) => listCampaigns(ctx),
  campaign: (_p, args, ctx) => getCampaign(ctx, parse(IdArgs, args).id),
};

export const campaignsMutation: Pick<
  MutationResolvers<Ctx>,
  'createCampaign' | 'updateCampaign' | 'sendCampaign'
> = {
  createCampaign: (_p, args, ctx) => createCampaign(ctx, parse(CreateArgs, args).input),
  updateCampaign: (_p, args, ctx) => updateCampaign(ctx, parse(UpdateArgs, args)),
  sendCampaign: (_p, args, ctx) => sendCampaign(ctx, parse(SendArgs, args)),
};
