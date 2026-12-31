import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

import { withTransaction } from '../../../core/db/transaction.js';

import { useTestDb } from '../../../test/harness.js';
import { RefCounterModel } from '../counter.model.js';
import { nextRef, refCounterId } from '../nextRef.js';

useTestDb();

describe('atomic ticket reference allocation', () => {
  it('does not advance or widen an exhausted seven-digit counter', async () => {
    const id = refCounterId('TCK', 2034);
    await RefCounterModel.create({ _id: id, seq: 9_999_998 });
    const now = new Date('2034-05-01T00:00:00Z');
    expect(await nextRef('TCK', now)).toMatch(/^TCK-34-9999999-\d$/);
    const before = await RefCounterModel.findById(id).lean();
    await expect(nextRef('TCK', now)).rejects.toThrow(/sequence/);
    expect(await RefCounterModel.findById(id).lean()).toEqual(before);
  });
  it('refuses invalid dates and kinds before creating a counter', async () => {
    const before = await RefCounterModel.countDocuments();
    await expect(nextRef('TCK', new Date(NaN))).rejects.toThrow(/year/);
    // @ts-expect-error unsupported reference kinds are refused at runtime too
    await expect(nextRef('APT', new Date('2035-01-01T00:00:00Z'))).rejects.toThrow(/kind/);
    expect(await RefCounterModel.countDocuments()).toBe(before);
  });
  it.each([false, true])(
    'allocates distinct consecutive references with transaction=%s',
    async (transactional) => {
      const year = transactional ? 2037 : 2036;
      const count = transactional ? 12 : 64;
      const now = new Date(`${year}-06-01T00:00:00Z`);
      await RefCounterModel.init();
      const refs = await Promise.all(
        Array.from({ length: count }, () =>
          transactional
            ? withTransaction((session) => nextRef('TCK', now, session))
            : nextRef('TCK', now),
        ),
      );
      expect(new Set(refs).size).toBe(count);
      expect(refs.map((ref) => Number(ref.split('-')[2])).sort((a, b) => a - b)).toEqual(
        Array.from({ length: count }, (_, index) => index + 1),
      );
      expect((await RefCounterModel.findById(refCounterId('TCK', year)).lean())?.seq).toBe(count);
    },
  );
  it.each([2031, 2032])('rolls back the whole counter and caller write in %s', async (year) => {
    const id = refCounterId('TCK', year);
    if (year === 2032) await RefCounterModel.create({ _id: id, seq: 7 });
    const before = await RefCounterModel.findById(id).lean();
    const writes = mongoose.connection.collection('ref_test_writes');
    await writes.insertOne({ tag: `control-${year}` });
    await expect(
      withTransaction(async (session) => {
        const ref = await nextRef('TCK', new Date(`${year}-06-01T00:00:00Z`), session);
        await writes.insertOne({ tag: `rollback-${year}`, ref }, { session });
        throw new Error('caller failed');
      }),
    ).rejects.toThrow('caller failed');
    expect(await RefCounterModel.findById(id).lean()).toEqual(before);
    expect(await writes.countDocuments({ tag: `rollback-${year}` })).toBe(0);
  });
  it('refuses a supplied session without an active transaction', async () => {
    const session = await mongoose.startSession();
    try {
      await expect(nextRef('TCK', new Date('2033-01-01T00:00:00Z'), session)).rejects.toThrow(
        /active transaction/,
      );
      expect(await RefCounterModel.findById(refCounterId('TCK', 2033)).lean()).toBeNull();
    } finally {
      await session.endSession();
    }
  });
  it('increments a persistent counter and switches year at Manila midnight', async () => {
    const before = new Date('2026-12-31T15:59:59Z');
    expect(await nextRef('TCK', before)).toBe('TCK-26-0000001-4');
    expect(await nextRef('TCK', before)).toMatch(/^TCK-26-0000002-\d$/);
    expect(await nextRef('TCK', new Date('2026-12-31T16:00:00Z'))).toBe('TCK-27-0000001-3');
    expect((await RefCounterModel.findById(refCounterId('TCK', 2026)).lean())?.seq).toBe(2);
  });
});
