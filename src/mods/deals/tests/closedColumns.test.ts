import mongoose from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import { addDays, manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs } from '../../../test/session.js';
import { DealModel } from '../db/deal.model.js';
import { CLOSED_WINDOW_DAYS, closedWindow } from '../service/pipeline.js';
import { appOptions, createAs, MOVE, salesPerson } from './helpers.js';

// pipeline.closed (DECISIONS 20, 21): WON and LOST closed in the last 90 Manila days, in scope.
const { app } = useTestApp(appOptions());
type People = Awaited<ReturnType<typeof salesPerson>>;
let rep: People, rep2: People, manager: People;
type Column = {
  stage: string;
  count: number;
  total: number;
  weighted: number;
  deals: Array<{
    id: string;
    stage: string;
    amount: number;
    closedAt: string;
    company: { id: string } | null;
  }>;
};
const BOARD = `query ($scope: PipelineScope) { pipeline(scope: $scope) {
  columns { stage } closed { stage count total weighted
    deals { id stage amount closedAt company { id } } } } }`;
const board = async (who: People, scope = 'MINE') => {
  const res = await gqlAs<{ pipeline: { columns: Array<{ stage: string }>; closed: Column[] } }>(
    who,
    BOARD,
    { scope },
  );
  expect(res.errors).toEqual([]);
  return res.data!.pipeline;
};

/** A deal of `who` created 120 days ago, moved to `stage` (closedOn optional). */
async function closed(who: People, amount: number, stage: 'WON' | 'LOST', closedOn?: string) {
  const deal = await createAs(who, { amount });
  await mongoose.connection
    .collection('deals')
    .updateOne(
      { _id: new mongoose.Types.ObjectId(deal.id) },
      { $set: { createdAt: manilaInstant(addDays(manilaDate(new Date()), -120), '09:00') } },
    );
  const extra = stage === 'LOST' ? { lostReason: 'PRICE' } : {};
  const res = await gqlAs(who, MOVE, { id: deal.id, v: 1, stage, closedOn, ...extra });
  expect(res.errors).toEqual([]);
  return deal.id;
}

const ids: Record<string, string> = {};
beforeAll(async () => {
  manager = await salesPerson(app(), 'SALES_MANAGER');
  rep = await salesPerson(app(), 'SALES_REP');
  rep2 = await salesPerson(app(), 'SALES_REP');
  const today = manilaDate(new Date());
  const firstDay = addDays(today, -(CLOSED_WINDOW_DAYS - 1));
  ids.wonEarly = await closed(rep, 10_000_00, 'WON', firstDay);
  ids.wonLate = await closed(rep, 25_000_50, 'WON');
  ids.lost = await closed(rep, 7_500_00, 'LOST');
  ids.beforeWindow = await closed(rep, 99_000_00, 'WON', addDays(firstDay, -1));
  ids.rep2Won = await closed(rep2, 3_000_00, 'WON');
  await createAs(rep, { amount: 1_00 });
});

describe('pipeline.closed', () => {
  it('WON then LOST for the last 90 days: totals, weighted = total for WON and 0 for LOST, newest first', async () => {
    const { columns, closed: done } = await board(rep);
    expect(columns.map((c) => c.stage)).toEqual(['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION']);
    expect(done.map((c) => [c.stage, c.count, c.total, c.weighted])).toEqual([
      ['WON', 2, 35_000_50, 35_000_50],
      ['LOST', 1, 7_500_00, 0],
    ]);
    expect(done[0]!.deals.map((d) => d.id)).toEqual([ids.wonLate, ids.wonEarly]);
    expect(done[1]!.deals.map((d) => d.id)).toEqual([ids.lost]);
    // The same card fields as the open columns.
    expect(done[0]!.deals[0]).toMatchObject({
      stage: 'WON',
      amount: 25_000_50,
      company: { id: rep.companyId },
    });
    const all = done.flatMap((c) => c.deals.map((d) => d.id));
    expect(all).not.toContain(ids.beforeWindow);
    expect(all).not.toContain(ids.rep2Won);
  });

  it('follows the scope: the manager TEAM board has both reps; MINE has none of theirs', async () => {
    const team = await board(manager, 'TEAM');
    expect(team.closed[0]!.deals.map((d) => d.id).sort()).toEqual(
      [ids.wonLate, ids.wonEarly, ids.rep2Won].sort(),
    );
    expect(team.closed[0]!.total).toBe(38_000_50);
    expect((await board(manager)).closed.map((c) => c.count)).toEqual([0, 0]);
    expect((await gqlAs(rep, BOARD, { scope: 'TEAM' })).code).toBe('FORBIDDEN');
  });

  it('the window is 90 Manila days and does not empty when the quarter turns', () => {
    // 1 Jan 2027 00:30 Manila is 31 Dec 16:30 UTC: the window still holds December.
    expect(closedWindow(new Date('2026-12-31T16:30:00Z'))).toEqual({
      start: manilaInstant('2026-10-04'),
      end: manilaInstant('2027-01-02'),
    });
    expect(closedWindow(new Date('2026-12-31T15:59:00Z'))).toEqual({
      start: manilaInstant('2026-10-03'),
      end: manilaInstant('2027-01-01'),
    });
  });

  it('is served by the stage/closedAt index without an in-memory sort', async () => {
    const { start, end } = closedWindow(new Date());
    const plan = (await DealModel.find({ stage: 'WON', closedAt: { $gte: start, $lt: end } })
      .sort({ closedAt: -1, _id: -1 })
      .limit(200)
      .explain('queryPlanner')) as unknown as { queryPlanner: { winningPlan: unknown } };
    const text = JSON.stringify(plan.queryPlanner.winningPlan);
    expect(text).toContain('stage_1_closedAt_-1__id_-1');
    expect(text).not.toContain('"stage":"SORT"');
  });
});
