import { type AppModule, stubs } from '../../core/module.js';
import { seed } from './seed.js';

export type { CampaignsPort } from './campaigns.port.js';
export { CAMPAIGN_LIMITS, CAMPAIGN_STATUSES, MAX_RECIPIENTS } from './db/campaign.model.js';

// Every root field answers NOT_IMPLEMENTED until wave 4 fills it in (boot needs a resolver each).
export const campaignsModule: AppModule = {
  name: 'campaigns',
  permissions: ['campaigns:read', 'campaigns:write', 'campaigns:send'],
  resolvers: {
    Query: stubs(['campaigns', 'campaign']),
    Mutation: stubs(['createCampaign', 'updateCampaign', 'sendCampaign']),
  },
  seed,
};
