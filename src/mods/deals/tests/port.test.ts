import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

import {
  makeCaller,
  makeKeylessCaller,
  makeTimelineEntry,
  unknownId,
} from '../../../test/factories/callers.js';
import { useTestDb } from '../../../test/harness.js';
import { dealsPort } from '../index.js';

// The "none" answers documented on DealsPort (stub and real implementation alike).
useTestDb();

const range = { start: '2026-12-01', end: '2026-12-31' };

describe('dealsPort: the none cases', () => {
  it('canRead is false for an unknown id, a malformed id and a caller without the key', async () => {
    const { caller } = makeCaller(['deals:read']);
    expect(await dealsPort.canRead(caller, unknownId())).toBe(false);
    expect(await dealsPort.canRead(caller, 'not-an-id')).toBe(false);
    expect(await dealsPort.canRead(makeKeylessCaller().caller, unknownId())).toBe(false);
  });

  it('describe and search answer [] with nothing to show', async () => {
    const { caller } = makeCaller(['deals:read']);
    expect(await dealsPort.describe(caller, [unknownId()])).toEqual([]);
    expect(await dealsPort.search(caller, 'renewal', 8)).toEqual([]);
    expect(await dealsPort.search(makeKeylessCaller().caller, 'renewal', 8)).toEqual([]);
  });

  it('staleFor and followUpsDue answer [] with no deals, and [] without deals:read', async () => {
    const { caller } = makeCaller(['deals:read']);
    expect(await dealsPort.staleFor(caller)).toEqual([]);
    expect(await dealsPort.followUpsDue(caller, 10)).toEqual([]);
    expect(await dealsPort.staleFor(makeKeylessCaller().caller)).toEqual([]);
    expect(await dealsPort.followUpsDue(makeKeylessCaller().caller)).toEqual([]);
  });

  it('forecastRows answers [] and stats answers zeros with no deals', async () => {
    const { caller } = makeCaller(['forecast:read']);
    expect(await dealsPort.forecastRows(caller, range, 'ALL')).toEqual([]);
    expect(await dealsPort.stats(range)).toEqual({ wonRevenue: 0, created: 0, won: 0 });
  });

  it('onTimeline does nothing (and does not throw) for refs to unknown deals', async () => {
    const session = await mongoose.startSession();
    try {
      const entries = [
        makeTimelineEntry(),
        makeTimelineEntry({ kind: 'TASK_CREATED', meta: { dueOn: '2026-12-29' } }),
        makeTimelineEntry({ kind: 'TASK_COMPLETED', meta: {} }),
      ];
      for (const entry of entries) {
        await expect(dealsPort.onTimeline(entry, { session })).resolves.toBe(undefined);
      }
    } finally {
      await session.endSession();
    }
  });
});
