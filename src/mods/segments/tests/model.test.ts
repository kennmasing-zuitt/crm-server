import { describe, expect, it } from 'vitest';

import { indexesOf } from '../../../test/factories/indexes.js';
import { makeSegment, type PlainRule } from '../../../test/factories/service.js';
import { useTestDb } from '../../../test/harness.js';
import { SegmentModel } from '../db/segment.model.js';

useTestDb();

const condition = { field: 'TAG', op: 'EQ', value: 'vip' };

describe('segments model', () => {
  it('has a unique name index that ignores case', async () => {
    expect(await indexesOf(SegmentModel)).toEqual(
      expect.arrayContaining([{ key: 'name', unique: true, partial: false }]),
    );
    await makeSegment({ name: 'Cebu VIPs' });
    await expect(makeSegment({ name: 'CEBU vips' })).rejects.toThrow(/E11000/);
  });

  it('accepts a depth-2 rule and refuses an empty one', async () => {
    const rule: PlainRule = {
      op: 'OR',
      conditions: [condition],
      groups: [{ op: 'AND', conditions: [condition, condition] }],
    };
    await expect(makeSegment({ rule })).resolves.toMatchObject({});
    await expect(makeSegment({ rule: { op: 'AND', conditions: [], groups: [] } })).rejects.toThrow(
      /at least one condition/,
    );
  });

  it('caps conditions at 20, groups at 5, IN values at 50; fields and ops are whitelisted', async () => {
    const many = (n: number) => Array.from({ length: n }, () => condition);
    const group = { op: 'AND' as const, conditions: [condition] };
    await expect(
      makeSegment({ rule: { op: 'AND', conditions: many(21), groups: [] } }),
    ).rejects.toThrow(/At most 20 conditions/);
    await expect(
      makeSegment({ rule: { op: 'AND', conditions: [], groups: Array(6).fill(group) } }),
    ).rejects.toThrow(/At most 5 groups/);
    const values = Array.from({ length: 51 }, (_, i) => `v${i}`);
    await expect(
      makeSegment({
        rule: { op: 'AND', conditions: [{ field: 'CITY', op: 'IN', values }], groups: [] },
      }),
    ).rejects.toThrow(/At most 50 values/);
    const bad = { field: 'EMAIL', op: 'EQ', value: 'x' };
    await expect(
      makeSegment({ rule: { op: 'AND', conditions: [bad], groups: [] } }),
    ).rejects.toThrow(/field/);
  });
});
