import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { makeCaller, makeKeylessCaller, unknownId } from '../../../test/factories/callers.js';
import { useTestDb } from '../../../test/harness.js';
import { SegmentModel } from '../db/segment.model.js';
import { segmentsPort } from '../index.js';

// The "none" answer documented on SegmentsPort (stub and real implementation alike).
useTestDb();

describe('segmentsPort: the none case', () => {
  it('canRead is false for an unknown id, a malformed id, and any segment without the key', async () => {
    const { caller } = makeCaller(['segments:read']);
    expect(await segmentsPort.canRead(caller, unknownId())).toBe(false);
    expect(await segmentsPort.canRead(caller, 'not-an-id')).toBe(false);
    const saved = await SegmentModel.create({
      name: 'Mga lead sa Davao',
      rule: { op: 'AND', conditions: [{ field: 'PROVINCE', op: 'EQ', value: 'Davao del Sur' }] },
      ownerId: new Types.ObjectId(),
    });
    const keyless = makeKeylessCaller().caller;
    expect(await segmentsPort.canRead(keyless, String(saved._id))).toBe(false);
    expect(await segmentsPort.describe(keyless, [String(saved._id)])).toEqual([]);
  });

  it('describe answers [] for [], unknown and malformed ids', async () => {
    const { caller } = makeCaller(['segments:read']);
    expect(await segmentsPort.describe(caller, [])).toEqual([]);
    expect(await segmentsPort.describe(caller, [unknownId(), 'not-an-id'])).toEqual([]);
  });

  it('evaluate answers null for an unknown or malformed segment id', async () => {
    expect(await segmentsPort.evaluate(unknownId())).toBeNull();
    expect(await segmentsPort.evaluate('not-an-id', { limit: 10, withEmail: true })).toBeNull();
  });
});
