import type { SeedContext } from '../../core/module.js';
import { withTransaction } from '../../core/db/transaction.js';
import { DEMO_ACCOUNTS, demoEmail } from '../../shared/seed/demo.js';
import { seedId } from '../../shared/seed/seedId.js';
import { CampaignModel, MAX_RECIPIENTS } from './db/campaign.model.js';
import { campaignDeps, type CampaignRow } from './service/deps.js';
import { queue } from './service/send.js';

const marketing = DEMO_ACCOUNTS.find((a) => a.roleKey === 'MARKETING')!;
const ACTOR = {
  id: String(seedId(`users:${demoEmail(marketing)}`)),
  name: `${marketing.given} ${marketing.family}`,
};

/** Demo campaigns on the seeded segments 1-3: two sent (QUEUED to the outbox), one DRAFT. */
export const SEED_CAMPAIGNS = [
  {
    segment: 1,
    send: true,
    name: 'Pasko 2026 thank-you',
    subject: 'Maligayang Pasko from our team',
    bodyText:
      'Thank you for a great 2026. Your holiday discount code is PASKO26, valid until 15 January.',
  },
  {
    segment: 2,
    send: true,
    name: 'Visayas and Mindanao roadshow',
    subject: 'See us at the Cebu and Davao roadshow',
    bodyText:
      'Our product roadshow visits Cebu on 20 January and Davao on 22 January. Reply to book a slot.',
  },
  {
    segment: 3,
    send: false,
    name: 'January restock for retail',
    subject: 'Restock early for the January rush',
    bodyText:
      'Order before 10 January for delivery within the week. Reply with your list for a quote.',
  },
] as const;

/**
 * Idempotent: `_id` = seedId('campaigns:<n>'); an existing campaign is left as it is. A campaign
 * to send is written as DRAFT and queued through the same queue() as sendCampaign, in one
 * transaction (outbox messages + CAMPAIGN_SENT per recipient).
 */
export async function seed(ctx: SeedContext): Promise<void> {
  const timeline = ctx.timelineAs(ACTOR);
  let created = 0;
  for (const [n, item] of SEED_CAMPAIGNS.entries()) {
    const _id = seedId(`campaigns:${n + 1}`);
    if (await CampaignModel.exists({ _id })) continue;
    const segmentId = String(seedId(`segments:${item.segment}`));
    const found = item.send
      ? await campaignDeps.segments.evaluate(segmentId, { withEmail: true, limit: MAX_RECIPIENTS })
      : null;
    const recipients = found ? await campaignDeps.contacts.emailsFor(found.contactIds) : [];
    await withTransaction(async (session) => {
      const [doc] = await CampaignModel.create(
        [
          {
            _id,
            name: item.name,
            segmentId,
            subject: item.subject,
            bodyText: item.bodyText,
            status: 'DRAFT',
          },
        ],
        { session },
      );
      if (item.send) {
        const row = doc!.toObject() as unknown as CampaignRow;
        await queue(row, recipients, timeline, campaignDeps, ctx.now, session);
      }
    });
    created += 1;
  }
  ctx.log(`  campaigns: ${created} created, ${SEED_CAMPAIGNS.length - created} kept`);
}
