import type { AppModule } from '../../core/module.js';
import { useSegmentUsage } from '../segments/index.js';
import { CampaignModel } from './db/campaign.model.js';
import { campaignsMutation, campaignsQuery } from './resolvers/index.js';
import { seed } from './seed.js';

export type { CampaignsPort } from './campaigns.port.js';
export { CAMPAIGN_LIMITS, CAMPAIGN_STATUSES, MAX_RECIPIENTS } from './db/campaign.model.js';

// deleteSegment asks campaigns whether a segment is in use (segments may not import campaigns).
useSegmentUsage(async (segmentId) => (await CampaignModel.exists({ segmentId })) !== null);

export const campaignsModule: AppModule = {
  name: 'campaigns',
  permissions: ['campaigns:read', 'campaigns:write', 'campaigns:send'],
  resolvers: { Query: campaignsQuery, Mutation: campaignsMutation },
  seed,
};
