import { describe, expect, it } from 'vitest';

import { indexesOf } from '../../../test/factories/indexes.js';
import { makeCampaign } from '../../../test/factories/service.js';
import { useTestDb } from '../../../test/harness.js';
import { CampaignModel } from '../db/campaign.model.js';

useTestDb();

describe('campaigns model', () => {
  it('has the plan C index, plus segmentId (SEGMENT_IN_USE check)', async () => {
    expect((await indexesOf(CampaignModel)).map((i) => i.key)).toEqual(
      expect.arrayContaining(['status,updatedAt', 'segmentId']),
    );
  });

  it('starts as a DRAFT at version 1', async () => {
    const { doc } = await makeCampaign();
    expect(doc.status).toBe('DRAFT');
    expect(doc.version).toBe(1);
  });

  it('refuses an empty body, an unknown status and more than 5000 recipients', async () => {
    await expect(makeCampaign({ bodyText: '' })).rejects.toThrow(/bodyText/);
    await expect(makeCampaign({ status: 'SENT' } as never)).rejects.toThrow(/status/);
    await expect(makeCampaign({ recipientCount: 5001 })).rejects.toThrow(/recipientCount/);
  });
});
