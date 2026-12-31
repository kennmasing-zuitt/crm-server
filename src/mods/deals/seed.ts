import { withTransaction } from '../../core/db/transaction.js';
import type { SeedContext } from '../../core/module.js';
import { usersPort } from '../users/index.js';
import { DealModel } from './db/deal.model.js';
import { seedHistory, seedRecords } from './seed/history.js';
import { resolveSeedDeals } from './seed/resolve.js';

/**
 * 60 demo deals (plan C section 7) from seed/deals.json + seed/deal-details.json: every stage,
 * 12 stale, 6 follow-up due, PHP 54,000 to 4,499,000.05, expected close in this and the next
 * Manila quarter. Idempotent: each deal is upserted by seedId('deals:<n>') with $setOnInsert, and
 * its timeline history is written only when the deal was inserted, in the same transaction.
 */
export async function seed(ctx: SeedContext): Promise<void> {
  const deals = resolveSeedDeals(ctx.now);
  let inserted = 0;
  let skipped = 0;
  for (const deal of deals) {
    const owner = await usersPort.byId(String(deal.ownerId));
    if (!owner) {
      skipped += 1;
      continue;
    }
    const writer = ctx.timelineAs({ id: owner.id, name: owner.name });
    const records = seedRecords(owner);
    const created = await withTransaction(async (session) => {
      const result = await DealModel.updateOne(
        { _id: deal.doc._id },
        { $setOnInsert: deal.doc },
        { upsert: true, timestamps: false, session },
      );
      if (result.upsertedCount !== 1) return false;
      await seedHistory(writer, records, deal, session);
      return true;
    });
    if (created) inserted += 1;
  }
  const unchanged = deals.length - inserted - skipped;
  ctx.log(`  deals: ${inserted} new, ${unchanged} unchanged, ${skipped} without a demo owner`);
}
