import { describe, expect, it } from 'vitest';

import { seedContext } from '../../../seed/context.js';
import { runSeeds } from '../../../seed/seeds.js';
import { useTestDb } from '../../../test/harness.js';
import { modules } from '../../index.js';
import { SegmentModel } from '../db/segment.model.js';
import { run } from '../service/read.js';
import type { Rule } from '../service/compile.js';

useTestDb();

/** Stored count and live preview count (the same `run` previewSegment uses) of every segment. */
async function counts() {
  const rows = await SegmentModel.find().sort({ name: 1 }).lean();
  return Promise.all(
    rows.map(async (row) => ({
      name: row.name,
      stored: row.lastCount,
      live: (await run(row.rule as unknown as Rule, { limit: 0 })).total,
      at: row.lastEvaluatedAt,
    })),
  );
}

describe('segments afterSeed: stored counts are taken after every seed', () => {
  it('right after a full seed, every stored count equals the live preview', async () => {
    const lines: string[] = [];
    const ctx = seedContext({
      demoPassword: 'tatlong bibe sa sapa',
      totpRoot: 'seed-root-for-segment-counts',
      now: new Date(),
      log: (line) => lines.push(line),
      secret: () => {},
    });
    // Records the counts the segments seed stored before the later seeds (tickets) ran.
    let before: Awaited<ReturnType<typeof counts>> = [];
    const mods = modules.map((mod) =>
      mod.name === 'segments'
        ? {
            ...mod,
            afterSeed: async (c: typeof ctx) => {
              before = await counts();
              await mod.afterSeed!(c);
            },
          }
        : mod,
    );
    await runSeeds(ctx, mods);

    const after = await counts();
    expect(after).toHaveLength(4);
    for (const row of after) expect([row.name, row.stored]).toEqual([row.name, row.live]);
    // The bug this guards: a later seed moved a live count away from the stored one.
    expect(before.some((row) => row.stored !== row.live)).toBe(true);
    expect(lines).toContain('  segments: 4 recounted');
    expect(lines.filter((l) => l.startsWith('counted: '))).toEqual(['counted: segments']);
    // Hooks run after every seed line.
    expect(lines.findIndex((l) => l.startsWith('counted: '))).toBeGreaterThan(
      lines.findLastIndex((l) => l.startsWith('seeded: ')),
    );

    // A second run creates nothing and recounts nothing: segments from an earlier run stay.
    const again: string[] = [];
    await runSeeds(seedContext({ ...ctx, now: new Date(), log: (l) => again.push(l) }), modules);
    expect(again).toContain('  segments: 0 recounted');
    const kept = await counts();
    expect(kept.map((r) => [r.name, r.stored, r.at?.getTime()])).toEqual(
      after.map((r) => [r.name, r.stored, r.at?.getTime()]),
    );
  }, 180_000);
});
