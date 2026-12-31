import { describe, expect, it } from 'vitest';

import { makeCaller, makeKeylessCaller, unknownId } from '../../../test/factories/callers.js';
import { useTestDb } from '../../../test/harness.js';
import { activitiesPort } from '../index.js';

// The "none" answers documented on ActivitiesPort (stub and real implementation alike).
useTestDb();

describe('activitiesPort: the none cases', () => {
  it('canRead is false for an unknown id, a malformed id and a caller without the key', async () => {
    const { caller } = makeCaller(['activities:read']);
    expect(await activitiesPort.canRead(caller, unknownId())).toBe(false);
    expect(await activitiesPort.canRead(caller, 'not-an-id')).toBe(false);
    expect(await activitiesPort.canRead(makeKeylessCaller().caller, unknownId())).toBe(false);
  });

  it('describe answers [] for unknown ids and for []', async () => {
    const { caller } = makeCaller(['activities:read']);
    expect(await activitiesPort.describe(caller, [unknownId()])).toEqual([]);
    expect(await activitiesPort.describe(caller, [])).toEqual([]);
  });

  it('threadFor answers [] for a record with no activities and without the key', async () => {
    const ref = { type: 'CONTACT' as const, id: unknownId() };
    expect(await activitiesPort.threadFor(makeCaller(['activities:read']).caller, ref, 20)).toEqual(
      [],
    );
    expect(await activitiesPort.threadFor(makeKeylessCaller().caller, ref, 20)).toEqual([]);
  });

  it('stats counts zero with no activities', async () => {
    expect(await activitiesPort.stats({ start: '2026-12-01', end: '2026-12-31' })).toEqual({
      logged: 0,
    });
  });
});
