import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

import {
  makeCaller,
  makeKeylessCaller,
  makeTimelineEntry,
  unknownId,
} from '../../../test/factories/callers.js';
import { useTestDb } from '../../../test/harness.js';
import { contactsPort } from '../index.js';

// The "none" answers documented on ContactsPort. They hold for the slice 0 stub and for the
// wave 4 implementation alike (empty database, unknown ids).
useTestDb();

describe('contactsPort: the none cases', () => {
  it('canRead is false for an unknown id, a malformed id and a caller without the key', async () => {
    const { caller } = makeCaller(['contacts:read']);
    expect(await contactsPort.canRead(caller, unknownId())).toBe(false);
    expect(await contactsPort.canRead(caller, 'not-an-id')).toBe(false);
    expect(await contactsPort.canRead(makeKeylessCaller().caller, unknownId())).toBe(false);
  });

  it('describe leaves out unknown ids and answers [] for []', async () => {
    const { caller } = makeCaller(['contacts:read']);
    expect(await contactsPort.describe(caller, [unknownId(), 'not-an-id'])).toEqual([]);
    expect(await contactsPort.describe(caller, [])).toEqual([]);
  });

  it('search finds nothing in an empty database and nothing without the key', async () => {
    expect(await contactsPort.search(makeCaller(['contacts:read']).caller, 'reyes', 8)).toEqual([]);
    expect(await contactsPort.search(makeKeylessCaller().caller, 'reyes', 8)).toEqual([]);
  });

  it('segmentQuery counts zero and returns no ids when nothing matches', async () => {
    const result = await contactsPort.segmentQuery({ lifecycle: 'CUSTOMER' }, { limit: 10 });
    expect(result).toEqual({ total: 0, ids: [] });
  });

  it('companyIdsWhere and emailsFor answer [] when there is nothing to return', async () => {
    const test = { field: 'industry', op: 'EQ', values: ['BPO'] } as const;
    expect(await contactsPort.companyIdsWhere(test)).toEqual([]);
    expect(await contactsPort.emailsFor([])).toEqual([]);
    expect(await contactsPort.emailsFor([unknownId()])).toEqual([]);
  });

  it('onTimeline does nothing (and does not throw) for refs to unknown contacts', async () => {
    const session = await mongoose.startSession();
    try {
      await expect(contactsPort.onTimeline(makeTimelineEntry(), { session })).resolves.toBe(
        undefined,
      );
    } finally {
      await session.endSession();
    }
  });
});
