import { readFileSync } from 'node:fs';

import mongoose, { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { makeTimelineEntry, unknownId } from '../../../test/factories/callers.js';
import { makeDeal } from '../../../test/factories/pipeline.js';
import { useTestDb } from '../../../test/harness.js';
import { DAY_MS } from '../../../shared/time/manila.js';
import { DealModel } from '../db/deal.model.js';
import { TOUCH_KINDS } from '../service/hook.js';
import { dealsPort } from '../index.js';

useTestDb();

const dealRef = (id: string) => ({ type: 'DEAL' as const, id, title: 'Deal' });
const run = async (entry: Parameters<typeof dealsPort.onTimeline>[0]) => {
  const session = await mongoose.startSession();
  try {
    await dealsPort.onTimeline(entry, { session });
  } finally {
    await session.endSession();
  }
};
const reload = async (id: string) => (await DealModel.findById(id).lean())!;

describe('dealsPort.onTimeline', () => {
  it('TOUCH_KINDS equals the activity kinds of contract/timeline-kinds.json', () => {
    const contract = JSON.parse(readFileSync('contract/timeline-kinds.json', 'utf8')) as {
      kinds: Array<{ kind: string; activity: boolean }>;
    };
    const touches = contract.kinds.filter((k) => k.activity).map((k) => k.kind);
    expect([...TOUCH_KINDS].sort()).toEqual(touches.sort());
  });

  it('a touch moves lastActivityAt forward on every linked deal, never back, without a version bump', async () => {
    const old = new Date(Date.now() - 20 * DAY_MS);
    const a = await makeDeal({ lastActivityAt: old });
    const b = await makeDeal({ lastActivityAt: old });
    const at = new Date(Date.now() - DAY_MS);
    await run(makeTimelineEntry({ refs: [dealRef(a.id), dealRef(b.id)], at }));
    for (const id of [a.id, b.id]) {
      const row = await reload(id);
      expect(row.lastActivityAt.getTime()).toBe(at.getTime());
      expect(row.version).toBe(1);
    }
    await run(makeTimelineEntry({ refs: [dealRef(a.id)], at: old }));
    expect((await reload(a.id)).lastActivityAt.getTime()).toBe(at.getTime());
  });

  it('a non-touch kind and a future-dated touch leave lastActivityAt alone', async () => {
    const old = new Date(Date.now() - 20 * DAY_MS);
    const deal = await makeDeal({ lastActivityAt: old });
    await run(
      makeTimelineEntry({ kind: 'DEAL_UPDATED', refs: [dealRef(deal.id)], at: new Date() }),
    );
    await run(
      makeTimelineEntry({ refs: [dealRef(deal.id)], at: new Date(Date.now() + 2 * DAY_MS) }),
    );
    expect((await reload(deal.id)).lastActivityAt.getTime()).toBe(old.getTime());
  });

  it('keeps openTasks: created adds once, updated moves the due date, completed removes and touches', async () => {
    const deal = await makeDeal();
    const taskId = unknownId();
    const subject = { type: 'ACTIVITY' as const, id: taskId, title: 'Send proposal' };
    const created = makeTimelineEntry({
      kind: 'TASK_CREATED',
      subject,
      refs: [subject, dealRef(deal.id)],
      meta: { dueOn: '2027-01-08', assigneeId: unknownId() },
    });
    await run(created);
    await run(created);
    let row = await reload(deal.id);
    expect(row.openTasks.map((t) => [String(t.taskId), t.dueOn])).toEqual([[taskId, '2027-01-08']]);
    const before = row.lastActivityAt.getTime();
    await run({
      ...created,
      kind: 'ACTIVITY_UPDATED',
      meta: { fields: ['dueOn'], dueOn: '2027-01-12' },
    });
    row = await reload(deal.id);
    expect(row.openTasks.map((t) => t.dueOn)).toEqual(['2027-01-12']);
    expect(row.lastActivityAt.getTime()).toBe(before);
    const doneAt = new Date();
    await run({ ...created, kind: 'TASK_COMPLETED', meta: {}, at: doneAt });
    row = await reload(deal.id);
    expect(row.openTasks).toEqual([]);
    expect(row.lastActivityAt.getTime()).toBe(doneAt.getTime());
    expect(row.version).toBe(1);
  });

  it('ignores a task entry without a valid dueOn, refs to unknown deals and non-deal refs', async () => {
    const deal = await makeDeal();
    const subject = { type: 'ACTIVITY' as const, id: unknownId(), title: 'Call' };
    for (const dueOn of ['2027-02-30', 'tomorrow', null]) {
      await run(
        makeTimelineEntry({
          kind: 'TASK_CREATED',
          subject,
          refs: [subject, dealRef(deal.id)],
          meta: { dueOn },
        }),
      );
    }
    expect((await reload(deal.id)).openTasks).toEqual([]);
    const lastBefore = (await reload(deal.id)).lastActivityAt.getTime();
    await run(makeTimelineEntry({ refs: [dealRef(String(new Types.ObjectId())), dealRef('bad')] }));
    expect((await reload(deal.id)).lastActivityAt.getTime()).toBe(lastBefore);
  });

  it('runs inside the writer transaction: an aborted transaction leaves the deal unchanged', async () => {
    const old = new Date(Date.now() - 20 * DAY_MS);
    const deal = await makeDeal({ lastActivityAt: old });
    const session = await mongoose.startSession();
    try {
      await expect(
        session.withTransaction(async () => {
          await dealsPort.onTimeline(
            makeTimelineEntry({ refs: [dealRef(deal.id)], at: new Date() }),
            { session },
          );
          throw new Error('abort');
        }),
      ).rejects.toThrow('abort');
    } finally {
      await session.endSession();
    }
    expect((await reload(deal.id)).lastActivityAt.getTime()).toBe(old.getTime());
  });
});
