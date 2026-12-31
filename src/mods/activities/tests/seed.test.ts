import { describe, expect, it } from 'vitest';

import type { PortCaller, TimelineEntryInput } from '../../../core/module.js';
import { ownerInScope } from '../../../shared/authz/scope.js';
import { isBusinessDay } from '../../../shared/time/business.js';
import { addDays, manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import { seedId } from '../../../shared/seed/seedId.js';
import { fakeSeedContext } from '../../../test/contexts.js';
import { useTestDb } from '../../../test/harness.js';
import { ActivityModel } from '../db/activity.model.js';
import { seed } from '../seed.js';
import { loadSeedLinks } from '../seed/links.js';
import { seedPlan } from '../seed/plan.js';

useTestDb();

const links = loadSeedLinks();
// A fixed run instant: Wednesday 30 Dec 2026, 10:15 Manila.
const now = new Date('2026-12-30T02:15:00Z');
const today = manilaDate(now);
// Answers like the real deals port: only for a caller with a principal and deals:read.
const seededDeals = {
  describe: async (c: PortCaller, ids: readonly string[]) =>
    !(await ownerInScope(c, 'deals:read', 'any owner'))
      ? []
      : links.deals
          .map((d) => ({ id: String(seedId(`deals:${d.n}`)), title: d.title }))
          .filter((d) => ids.includes(d.id)),
};

function context() {
  const entries: { actor: string | null; entry: TimelineEntryInput }[] = [];
  const { ctx, lines } = fakeSeedContext({
    now,
    timelineAs: (actor) => ({
      add: async (entry) => {
        entries.push({ actor: actor.id, entry });
        return {
          ...entry,
          id: 'x',
          actorId: actor.id,
          actorName: actor.name,
          meta: {},
          at: entry.at ?? now,
          refs: [...entry.refs],
        };
      },
      addMany: async () => 0,
    }),
  });
  return { ctx, lines, entries };
}

describe('seed plan', () => {
  const plan = seedPlan(links, now);

  it('300 rows: CALL 105, EMAIL 75, MEETING 45, NOTE 30, TASK 45 (15 done, 12 overdue, 6 today, 12 later)', () => {
    const count = (k: string) => plan.filter((r) => r.kind === k).length;
    expect([count('CALL'), count('EMAIL'), count('MEETING'), count('NOTE'), count('TASK')]).toEqual(
      [105, 75, 45, 30, 45],
    );
    const tasks = plan.filter((r) => r.kind === 'TASK');
    expect(tasks.filter((t) => t.doneAt)).toHaveLength(15);
    const open = tasks.filter((t) => !t.doneAt).map((t) => t.dueOn!);
    expect(open.filter((d) => d < today)).toHaveLength(12);
    expect(open.filter((d) => d === today)).toHaveLength(6);
    expect(open.filter((d) => d > today)).toHaveLength(12);
  });

  it('touches happen in the past 90 days on Manila business days, at most now', () => {
    for (const row of plan) {
      expect(row.occurredAt.getTime(), `row ${row.n}`).toBeLessThan(now.getTime());
      expect(row.occurredAt.getTime()).toBeGreaterThan(now.getTime() - 120 * 86_400_000);
      if (row.kind !== 'TASK' && !row.links.dealId) {
        expect(isBusinessDay(manilaDate(row.occurredAt)), `row ${row.n}`).toBe(true);
      }
      if (row.doneAt) expect(row.doneAt.getTime()).toBeLessThanOrEqual(now.getTime());
      expect(row.refs.length).toBeGreaterThan(0);
      expect(row.refs.every((r) => r.title.length > 0 && r.title.length <= 120)).toBe(true);
    }
  });

  it("deal touches never pass the deal's own lastActivityAt (stale deals stay stale)", () => {
    for (const row of plan.filter((r) => r.links.dealId && (r.kind !== 'TASK' || r.doneAt))) {
      const deal = links.deals.find((d) => String(seedId(`deals:${d.n}`)) === row.links.dealId)!;
      const last = manilaInstant(addDays(today, -deal.touchDaysAgo), deal.touchTime);
      const touch = row.doneAt ?? row.occurredAt;
      expect(touch.getTime(), `row ${row.n} deal ${deal.n}`).toBeLessThanOrEqual(last.getTime());
    }
  });

  it('owners are the sales demo accounts; links point at seeded keys with mirrored titles', () => {
    expect(new Set(seedPlan(links, now).map((r) => r.owner))).toEqual(
      new Set(['rep', 'rep2', 'rep3', 'manager']),
    );
    const first = plan[0]!;
    const c = links.contacts.find(
      (x) => String(seedId(`contacts:${x.n}`)) === first.links.contactIds[0],
    )!;
    expect(first.refs[0]).toEqual({
      type: 'CONTACT',
      id: first.links.contactIds[0],
      title: c.name,
    });
  });

  it('a contact with several activities gets a mix of kinds and subjects', () => {
    const byContact = new Map<string, { kinds: Set<string>; subjects: Set<string>; n: number }>();
    for (const row of plan.filter((r) => !r.links.dealId)) {
      for (const id of row.links.contactIds) {
        const e = byContact.get(id) ?? { kinds: new Set(), subjects: new Set(), n: 0 };
        e.kinds.add(row.kind);
        e.subjects.add(row.subject);
        e.n += 1;
        byContact.set(id, e);
      }
    }
    for (const [id, e] of byContact) {
      if (e.n >= 3) expect(e.kinds.size, id).toBeGreaterThan(1);
      expect(e.subjects.size, id).toBe(e.n);
    }
  });

  it('is a pure function of now', () => {
    expect(JSON.stringify(seedPlan(links, now))).toBe(JSON.stringify(plan));
  });
});

describe('seed()', () => {
  it('skips when the deals seed has not run (stub deals port)', async () => {
    const { ctx, lines, entries } = context();
    await seed(ctx, { describe: async () => [] });
    expect(lines).toEqual(['  activities: no seeded deals found, skipped']);
    expect(entries).toEqual([]);
    expect(await ActivityModel.countDocuments()).toBe(0);
  });

  it('fails loudly when a seeded deal title differs from links.json', async () => {
    const { ctx } = context();
    const renamed = {
      describe: async (c: PortCaller, ids: readonly string[]) =>
        (await seededDeals.describe(c, ids)).map((d, i) =>
          i === 3 ? { ...d, title: 'Renamed' } : d,
        ),
    };
    await expect(seed(ctx, renamed)).rejects.toThrow(
      'activities seed: deals 4 differ from seed/links.json.',
    );
  });

  it('writes 300 activities with one entry each (+15 completions) as their owners; a rerun adds nothing', async () => {
    const run = context();
    await seed(run.ctx, seededDeals);
    expect(await ActivityModel.countDocuments()).toBe(300);
    expect(await ActivityModel.countDocuments({ kind: 'TASK', doneAt: { $ne: null } })).toBe(15);
    expect(run.entries).toHaveLength(315);
    expect(run.entries.filter((e) => e.entry.kind === 'TASK_COMPLETED')).toHaveLength(15);
    const call = await ActivityModel.findById(seedId('activities:1')).lean();
    const entry = run.entries.find((e) => e.entry.subject.id === String(call?._id))!;
    expect(entry.actor).toBe(String(call?.ownerId));
    expect(entry.entry.at?.getTime()).toBe(call?.occurredAt.getTime());
    expect(run.lines.at(-1)).toBe('  activities: 300 created, 0 already there');

    const again = context();
    await seed(again.ctx, seededDeals);
    expect(again.entries).toEqual([]);
    expect(again.lines.at(-1)).toBe('  activities: 0 created, 300 already there');
    expect(await ActivityModel.countDocuments()).toBe(300);
  }, 60_000);
});
