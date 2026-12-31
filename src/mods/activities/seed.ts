import type { PortCaller, SeedContext } from '../../core/module.js';
import { withTransaction } from '../../core/db/transaction.js';
import { seedId } from '../../shared/seed/seedId.js';
import { DEMO_ACCOUNTS, demoEmail } from '../../shared/seed/demo.js';
import { type DealsPort, dealsPort } from '../deals/index.js';
import { rolesPort } from '../roles/index.js';
import { ActivityModel } from './db/activity.model.js';
import { loadSeedLinks, type SeedLinks } from './seed/links.js';
import { seedPlan } from './seed/plan.js';
import { insertActivity, markDone } from './service/write.js';

/**
 * A read-only caller for the seed's own check of the seeded deals: the demo Super Admin holding
 * deals:read over all records and nothing else (ports need a principal to apply a scope).
 */
const seedReader: PortCaller = {
  requestId: 'seed',
  principal: {
    id: String(seedId('users:super@crm.local')),
    email: 'super@crm.local',
    roleKey: rolesPort.topRole(),
    name: { given: 'Seed', family: 'Reader' },
    team: null,
    lastSignInAt: null,
  },
  permissions: new Set(['deals:read']),
  scopes: new Map([['deals:read', 'ALL']]),
  teamMemberIds: async () => [],
  audit: async () => {},
  records: { canRead: async () => false, describe: async () => [] },
};

function actorOf(local: string) {
  const account = DEMO_ACCOUNTS.find((a) => a.local === local)!;
  return {
    id: String(seedId(`users:${demoEmail(account)}`)),
    name: `${account.given} ${account.family}`,
  };
}

/**
 * True when the deals the links mirror are in the database with the same titles. None found:
 * the deals seed has not run (false, nothing written). A different title: the mirror drifted
 * from s-pipeline's seed, which is a bug to fix (throws).
 */
export async function seededDealsMatch(links: SeedLinks, deals: Pick<DealsPort, 'describe'>) {
  const ids = links.deals.map((d) => String(seedId(`deals:${d.n}`)));
  const found = new Map((await deals.describe(seedReader, ids)).map((r) => [r.id, r.title]));
  if (found.size === 0) return false;
  const drift = links.deals.filter((d, i) => found.get(ids[i]!) !== d.title).map((d) => d.n);
  if (drift.length) {
    throw new Error(`activities seed: deals ${drift.join(', ')} differ from seed/links.json.`);
  }
  return true;
}

/**
 * 300 demo activities (plan C section 7), idempotent: _id = seedId('activities:<n>'), written
 * only when missing, each through the same insert as logActivity (activity + timeline entry in
 * one transaction, as its owner via ctx.timelineAs, dated at occurredAt) so every linked record's
 * timeline and lastActivityAt fill. Done tasks are completed through the same path as completeTask.
 */
export async function seed(
  ctx: SeedContext,
  deals: Pick<DealsPort, 'describe'> = dealsPort,
): Promise<void> {
  const links = loadSeedLinks();
  if (!(await seededDealsMatch(links, deals))) {
    ctx.log('  activities: no seeded deals found, skipped');
    return;
  }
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
