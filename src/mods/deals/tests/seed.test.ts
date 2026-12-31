import { describe, expect, it } from 'vitest';

import { fakeSeedContext } from '../../../test/contexts.js';
import { useTestDb } from '../../../test/harness.js';
import { DEAL_STAGES } from '../db/deal.model.js';
import { DealModel } from '../db/deal.model.js';
import { seedId } from '../../../shared/seed/seedId.js';
import { manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import { usersModule } from '../../users/index.js';
import type { TimelineEntryInput } from '../../../core/module.js';
import { resolveSeedDeals, type SeedDeal } from '../seed/resolve.js';
import { isFollowUpDue, isOpenStage, isStale } from '../service/rules.js';
import { dealsModule } from '../index.js';

useTestDb();

const NOW = manilaInstant('2027-01-01', '12:00');

const quarterOf = (date: string) => {
  const [y, m] = date.split('-').map(Number) as [number, number];
  return y * 4 + Math.floor((m - 1) / 3);
};
const count = (deals: SeedDeal[], test: (d: SeedDeal['doc']) => boolean) =>
  deals.filter((d) => test(d.doc)).length;

describe('seed data (resolved against a fixed now)', () => {
  const deals = resolveSeedDeals(NOW);

  it('60 deals over every stage and the four sales owners, with deterministic ids', () => {
    expect(deals).toHaveLength(60);
    expect(new Set(deals.map((d) => String(d.doc._id))).size).toBe(60);
    expect(String(deals[0]!.doc._id)).toBe(String(seedId('deals:1')));
    for (const stage of DEAL_STAGES)
      expect(
        count(deals, (d) => d.stage === stage),
        stage,
      ).toBeGreaterThan(3);
    const owners = new Set(deals.map((d) => String(d.ownerId)));
    expect(owners).toEqual(
      new Set(
        ['rep', 'rep2', 'rep3', 'manager'].map((l) => String(seedId(`users:${l}@crm.local`))),
      ),
    );
  });

  it('12 stale and 6 follow-up-due deals, all open', () => {
    expect(count(deals, (d) => isStale(d.stage, d.lastActivityAt as Date, NOW))).toBe(12);
    expect(count(deals, (d) => isFollowUpDue(d.stage, d.followUpOn as string, NOW))).toBe(6);
  });

  it('amounts PHP 50,000 to 5,000,000 in whole centavos; open deals close this or next quarter', () => {
    for (const { doc } of deals) {
      expect(Number.isInteger(doc.amount)).toBe(true);
      expect(doc.amount as number).toBeGreaterThanOrEqual(5_000_000);
      expect(doc.amount as number).toBeLessThanOrEqual(500_000_000);
    }
    const q = quarterOf(manilaDate(NOW));
    const open = deals.filter((d) => isOpenStage(d.doc.stage));
    expect(new Set(open.map((d) => quarterOf(d.doc.expectedCloseOn as string)))).toEqual(
      new Set([q, q + 1]),
    );
  });

  it('closed deals carry closedAt (LOST with a reason); history is never in the future', () => {
    for (const { doc } of deals) {
      const closed = !isOpenStage(doc.stage);
      expect(!!doc.closedAt, String(doc.title)).toBe(closed);
      if (doc.stage === 'LOST') expect(doc.lostReason).toBeTruthy();
      expect(doc.createdAt.getTime()).toBeLessThanOrEqual((doc.lastActivityAt as Date).getTime());
      expect((doc.lastActivityAt as Date).getTime()).toBeLessThanOrEqual(NOW.getTime());
    }
  });

  it('links use the seedId keys of the companies and contacts seeds', () => {
    const first = deals[0]!.doc;
    expect(String(first.companyId)).toMatch(/^[0-9a-f]{24}$/);
    const companyIds = Array.from({ length: 40 }, (_, i) => String(seedId(`companies:${i + 1}`)));
    const contactIds = Array.from({ length: 120 }, (_, i) => String(seedId(`contacts:${i + 1}`)));
    for (const { doc } of deals) {
      expect(companyIds).toContain(String(doc.companyId));
      for (const id of doc.contactIds as unknown[]) expect(contactIds).toContain(String(id));
    }
  });
});

describe('seed run', () => {
  it('inserts 60 deals with their history once; a second run changes nothing', async () => {
    await usersModule.seed!(fakeSeedContext().ctx);
    const entries: TimelineEntryInput[] = [];
    const writer = {
      add: async (entry: TimelineEntryInput) => {
        entries.push(entry);
        return entry as never;
      },
      addMany: async () => 0,
    };
    const { ctx, lines } = fakeSeedContext({ timelineAs: () => writer });
    await dealsModule.seed!(ctx);
    expect(await DealModel.countDocuments()).toBe(60);
    expect(lines.at(-1)).toContain('60 new, 0 unchanged, 0 without a demo owner');
    expect(entries.filter((e) => e.kind === 'DEAL_CREATED')).toHaveLength(60);
    expect(entries.filter((e) => e.kind === 'DEAL_WON')).toHaveLength(10);
    expect(entries.filter((e) => e.kind === 'DEAL_LOST')).toHaveLength(6);
    expect(entries.every((e) => e.refs.some((r) => r.type === 'COMPANY'))).toBe(true);
    const before = await DealModel.find().sort({ _id: 1 }).lean();
    const again = fakeSeedContext({ timelineAs: () => writer });
    await dealsModule.seed!(again.ctx);
    expect(again.lines.at(-1)).toContain('0 new, 60 unchanged');
    expect(await DealModel.find().sort({ _id: 1 }).lean()).toEqual(before);
    expect(entries.filter((e) => e.kind === 'DEAL_CREATED')).toHaveLength(60);
    const stale = await DealModel.countDocuments({
      stage: { $in: ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION'] },
      lastActivityAt: { $lt: new Date(Date.now() - 7 * 86_400_000) },
    });
    expect(stale).toBe(12);
  });
});
