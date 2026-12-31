import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

import {
  makeCaller,
  makeKeylessCaller,
  makeTimelineEntry,
  unknownId,
} from '../../../test/factories/callers.js';
import { useTestDb } from '../../../test/harness.js';
import { companiesPort } from '../index.js';

// The "none" answers documented on CompaniesPort (stub and real implementation alike).
useTestDb();

describe('companiesPort: the none cases', () => {
  it('canRead is false for an unknown id, a malformed id and a caller without the key', async () => {
    const { caller } = makeCaller(['companies:read']);
    expect(await companiesPort.canRead(caller, unknownId())).toBe(false);
    expect(await companiesPort.canRead(caller, 'not-an-id')).toBe(false);
    expect(await companiesPort.canRead(makeKeylessCaller().caller, unknownId())).toBe(false);
  });

  it('describe leaves out unknown ids and answers [] for []', async () => {
    const { caller } = makeCaller(['companies:read']);
    expect(await companiesPort.describe(caller, [unknownId()])).toEqual([]);
    expect(await companiesPort.describe(caller, [])).toEqual([]);
  });

  it('search finds nothing in an empty database and nothing without the key', async () => {
    expect(await companiesPort.search(makeCaller(['companies:read']).caller, 'ayala', 8)).toEqual(
      [],
    );
    expect(await companiesPort.search(makeKeylessCaller().caller, 'ayala', 8)).toEqual([]);
  });

  it('idsWhere answers [] when no company passes the test', async () => {
    expect(await companiesPort.idsWhere({ field: 'size', op: 'IN', values: ['S_1_10'] })).toEqual(
      [],
    );
  });

  it('onTimeline does nothing (and does not throw) for refs to unknown companies', async () => {
    const session = await mongoose.startSession();
    try {
      await expect(companiesPort.onTimeline(makeTimelineEntry(), { session })).resolves.toBe(
        undefined,
      );
    } finally {
      await session.endSession();
    }
  });
});
