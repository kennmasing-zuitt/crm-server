import type { RecordRef, SeedContext } from '../../core/module.js';
import { withTransaction } from '../../core/db/transaction.js';
import { seedId } from '../../shared/seed/seedId.js';
import { DEMO_ACCOUNTS, demoEmail } from '../../shared/seed/demo.js';
import { ActivityModel } from './db/activity.model.js';
import { loadSeedLinks, type SeedLinks } from './seed/links.js';
import { seedPlan } from './seed/plan.js';
import { insertActivity, markDone } from './service/write.js';

function actorOf(local: string) {
  const account = DEMO_ACCOUNTS.find((a) => a.local === local)!;
  return {
    id: String(seedId(`users:${demoEmail(account)}`)),
    name: `${account.given} ${account.family}`,
  };
}

/** Every record links.json mirrors, as refs with the mirrored titles. */
function mirrored(links: SeedLinks): RecordRef[] {
  return [
    ...links.companies.map((c) => ({
      type: 'COMPANY' as const,
      key: `companies:${c.n}`,
      title: c.name,
    })),
    ...links.contacts.map((c) => ({
      type: 'CONTACT' as const,
      key: `contacts:${c.n}`,
      title: c.name,
    })),
    ...links.deals.map((d) => ({ type: 'DEAL' as const, key: `deals:${d.n}`, title: d.title })),
  ].map(({ type, key, title }) => ({ type, id: String(seedId(key)), title }));
}

/**
 * Fixed check before writing (DECISIONS 19): every company, contact and deal links.json mirrors
 * must exist with the same title, read live through SeedContext.describe (the unscoped seed
 * caller). A missing or renamed record means the mirror drifted from the people/deals seeds, or
 * they have not run: the seed throws, it never skips. Relations and owners are pinned by
 * src/test/seedLinks.test.ts against the generator.
 */
export async function assertLinksLive(ctx: Pick<SeedContext, 'describe'>, links: SeedLinks) {
  const want = mirrored(links);
  const live = new Map((await ctx.describe(want)).map((r) => [`${r.type}:${r.id}`, r.title]));
  const drift = want.filter((r) => live.get(`${r.type}:${r.id}`) !== r.title);
  if (drift.length) {
    const sample = drift.slice(0, 5).map((r) => `${r.type} "${r.title}"`);
    throw new Error(
      `activities seed: ${drift.length} linked records missing or renamed vs seed/links.json ` +
        `(${sample.join(', ')}). Seed contacts/companies/deals first, or regenerate links.json.`,
    );
  }
}

/**
 * 300 demo activities (plan C section 7), idempotent: _id = seedId('activities:<n>'), written
 * only when missing, each through the same insert as logActivity (activity + timeline entry in
 * one transaction, as its owner via ctx.timelineAs, dated at occurredAt) so every linked record's
 * timeline and lastActivityAt fill. Done tasks are completed through the same path as completeTask.
 */
export async function seed(ctx: SeedContext): Promise<void> {
  const links = loadSeedLinks();
  await assertLinksLive(ctx, links);
  let created = 0;
  let existing = 0;
  for (const row of seedPlan(links, ctx.now)) {
    const _id = seedId(`activities:${row.n}`);
    if (await ActivityModel.exists({ _id })) {
      existing += 1;
      continue;
    }
    const actor = actorOf(row.owner);
    const timeline = ctx.timelineAs(actor);
    const assigneeId = row.kind === 'TASK' ? actor.id : undefined;
    await withTransaction(async (session) => {
      const data = { ...row, id: _id, ownerId: actor.id, assigneeId };
      const doc = await insertActivity(timeline, data, row.refs, session);
      if (row.doneAt) await markDone(timeline, doc, row.refs, row.doneAt, session);
    });
    created += 1;
  }
  ctx.log(`  activities: ${created} created, ${existing} already there`);
}
