import { z } from 'zod';

import { expectedVersion, objectId, text } from '../../../shared/validation/fields.js';
import { CAMPAIGN_LIMITS } from '../db/campaign.model.js';

const CampaignIn = z.object({
  name: text(CAMPAIGN_LIMITS.name),
  segmentId: objectId,
  subject: text(CAMPAIGN_LIMITS.subject),
  bodyText: text(CAMPAIGN_LIMITS.bodyText),
});
export type CampaignInput = z.output<typeof CampaignIn>;

export const IdArgs = z.object({ id: objectId });
export const CreateArgs = z.object({ input: CampaignIn });
export const UpdateArgs = z.object({ id: objectId, expectedVersion, input: CampaignIn });
export const SendArgs = z.object({ id: objectId, expectedVersion });
