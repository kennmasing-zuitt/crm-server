import type { SeedContext } from '../../core/module.js';
import { withTransaction } from '../../core/db/transaction.js';
import { DEMO_ACCOUNTS, demoEmail } from '../../shared/seed/demo.js';
import { seedId } from '../../shared/seed/seedId.js';
import { SegmentModel } from './db/segment.model.js';
import type { Rule } from './service/compile.js';
import { segmentDeps } from './service/deps.js';
import { evaluate, run } from './service/read.js';

const marketing = DEMO_ACCOUNTS.find((a) => a.roleKey === 'MARKETING')!;
const OWNER = {
  id: String(seedId(`users:${demoEmail(marketing)}`)),
  name: `${marketing.given} ${marketing.family}`,
};

/** The four demo segments (plan C section 7), owned by the Marketing demo account. */
export const SEED_SEGMENTS: ReadonlyArray<{ name: string; rule: Rule }> = [
  {
    name: 'Metro Manila customers',
    rule: {
      op: 'AND',
      conditions: [
        { field: 'LIFECYCLE', op: 'EQ', value: 'CUSTOMER' },
        { field: 'PROVINCE', op: 'EQ', value: 'Metro Manila' },
      ],
      groups: [],
    },
  },
  {
    name: 'Visayas and Mindanao leads',
    rule: {
      op: 'AND',
      conditions: [{ field: 'LIFECYCLE', op: 'IN', values: ['LEAD', 'PROSPECT'] }],
      groups: [
        {
          op: 'OR',
          conditions: [
            { field: 'PROVINCE', op: 'IN', values: ['Cebu', 'Iloilo', 'Negros Occidental'] },
            { field: 'PROVINCE', op: 'IN', values: ['Davao del Sur', 'Misamis Oriental'] },
          ],
        },
      ],
    },
  },
  {
    name: 'Retail and food accounts',
    rule: {
      op: 'AND',
      conditions: [{ field: 'COMPANY_INDUSTRY', op: 'IN', values: ['RETAIL', 'FOOD_BEVERAGE'] }],
      groups: [],
    },
  },
  {
    name: 'Active in the last 30 days',
    rule: {
      op: 'AND',
      conditions: [{ field: 'LAST_ACTIVITY_AT', op: 'WITHIN_DAYS', days: 30 }],
      groups: [],
    },
  },
];

/**
 * Idempotent: `_id` = seedId('segments:<n>'); an existing segment is left as it is. A new one is
 * counted now and gets its SEGMENT_CREATED entry in the same transaction.
 */
export async function seed(ctx: SeedContext): Promise<void> {
  const writer = ctx.timelineAs(OWNER);
  let created = 0;
  for (const [n, item] of SEED_SEGMENTS.entries()) {
    const _id = seedId(`segments:${n + 1}`);
    if (await SegmentModel.exists({ _id })) continue;
    const { total } = await run(item.rule, { limit: 0 }, { ...segmentDeps, now: () => ctx.now });
    await withTransaction(async (session) => {
      await SegmentModel.create(
        [
          {
            _id,
            name: item.name,
            rule: structuredClone(item.rule) as never, // Mongoose wants mutable arrays.
            ownerId: OWNER.id,
            lastCount: total,
            lastEvaluatedAt: ctx.now,
          },
        ],
        { session },
      );
      await writer.add(
        {
          kind: 'SEGMENT_CREATED',
          subject: { type: 'SEGMENT', id: String(_id), title: item.name },
          refs: [],
          summary: `Segment created with ${total} contacts`,
          at: ctx.now,
        },
        { session },
      );
    });
    created += 1;
  }
  ctx.log(`  segments: ${created} created, ${SEED_SEGMENTS.length - created} kept`);
}

/**
 * afterSeed: the tickets seed (after this one) adds activity, which moves "Active in the last 30
 * days". Recounts every demo segment this run created or evaluated (lastEvaluatedAt at or after
 * the run's start), through the same count the live preview uses; older segments stay as they are.
 */
export async function refreshCounts(ctx: SeedContext): Promise<void> {
  const ids = SEED_SEGMENTS.map((_, n) => seedId(`segments:${n + 1}`));
  const rows = await SegmentModel.find(
    { _id: { $in: ids }, lastEvaluatedAt: { $gte: ctx.now } },
    { _id: 1 },
  ).lean();
  for (const row of rows) await evaluate(String(row._id), { limit: 0 });
  ctx.log(`  segments: ${rows.length} recounted`);
}
