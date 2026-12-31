import { beforeAll, describe, expect, it } from 'vitest';

import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { DealModel } from '../db/deal.model.js';
import {
  appOptions,
  createAs,
  DEAL,
  type DealOut,
  MOVE,
  salesPerson,
  TIMELINE,
} from './helpers.js';

const { app } = useTestApp(appOptions());

type People = Awaited<ReturnType<typeof salesPerson>>;
let rep: People, rep2: People;
type Entries = {
  timeline: {
    items: Array<{ kind: string; summary: string; meta: Array<{ key: string; value: string }> }>;
  };
};
type Moved = { moveDeal: DealOut };

const PIPELINE = `query { pipeline { columns { stage probability count total weighted deals { id position } } } }`;

const move = (id: string, v: number, stage: string, extra: Record<string, unknown> = {}) =>
  gqlAs<Moved>(rep, MOVE, { id, v, stage, ...extra });

beforeAll(async () => {
  rep = await salesPerson(app(), 'SALES_REP');
  rep2 = await salesPerson(app(), 'SALES_REP');
});

describe('moveDeal', () => {
  it('moves to another open stage at the end of the column with DEAL_STAGE_CHANGED', async () => {
    const deal = await createAs(rep);
    const res = await move(deal.id, 1, 'PROPOSAL');
    expect(res.data!.moveDeal).toMatchObject({ stage: 'PROPOSAL', probability: 50, version: 2 });
    expect(res.data!.moveDeal.closedAt).toBeNull();
    const tl = await gqlAs<Entries>(rep, TIMELINE, { id: deal.id });
    expect(tl.data!.timeline.items[0]).toMatchObject({
      kind: 'DEAL_STAGE_CHANGED',
      summary: 'Moved from Lead to Proposal',
      meta: [
        { key: 'from', value: 'LEAD' },
        { key: 'to', value: 'PROPOSAL' },
      ],
    });
  });

  it('WON stamps closedAt and writes DEAL_WON; LOST without a reason is LOST_REASON_REQUIRED', async () => {
    const deal = await createAs(rep, { amount: 12_345_678 });
    const won = await move(deal.id, 1, 'WON');
    expect(won.data!.moveDeal).toMatchObject({
      stage: 'WON',
      probability: 100,
      weighted: 12_345_678,
    });
    expect(Date.parse(won.data!.moveDeal.closedAt!)).toBeGreaterThan(Date.now() - 60_000);
    const tl = await gqlAs<Entries>(rep, TIMELINE, { id: deal.id });
    expect(tl.data!.timeline.items[0]).toMatchObject({
      kind: 'DEAL_WON',
      summary: 'Won at ₱123,456.78 (was Lead)',
    });
    const other = await createAs(rep);
    const noReason = await move(other.id, 1, 'LOST');
    expect(noReason.code).toBe('LOST_REASON_REQUIRED');
    expect((await gqlAs<{ deal: DealOut }>(rep, DEAL, { id: other.id })).data!.deal.version).toBe(
      1,
    );
  });

  it('LOST keeps the reason and note; reopening clears closedAt, reason and note', async () => {
    const deal = await createAs(rep);
    const lost = await move(deal.id, 1, 'LOST', {
      lostReason: 'COMPETITOR',
      lostNote: '  Mas mura sa iba ',
    });
    expect(lost.data!.moveDeal).toMatchObject({
      stage: 'LOST',
      weighted: 0,
      lostReason: 'COMPETITOR',
      lostNote: 'Mas mura sa iba',
      stale: false,
      nextActivity: { state: 'NONE', at: null },
    });
    const tl = await gqlAs<Entries>(rep, TIMELINE, { id: deal.id });
    expect(tl.data!.timeline.items[0]).toMatchObject({
      kind: 'DEAL_LOST',
      summary: 'Lost: Competitor (was Lead)',
      meta: [
        { key: 'from', value: 'LEAD' },
        { key: 'lostReason', value: 'COMPETITOR' },
      ],
    });
    const reopened = await move(deal.id, 2, 'NEGOTIATION');
    expect(reopened.data!.moveDeal).toMatchObject({
      stage: 'NEGOTIATION',
      closedAt: null,
      lostReason: null,
      lostNote: null,
      version: 3,
    });
  });

  it('a reason on a non-LOST move and a note over 200 characters are VALIDATION_ERROR', async () => {
    const deal = await createAs(rep);
    const reason = await move(deal.id, 1, 'WON', { lostReason: 'PRICE' });
    expect(reason.errors[0]?.extensions.fields).toEqual([
      expect.objectContaining({ path: 'lostReason' }),
    ]);
    const note = await move(deal.id, 1, 'LOST', { lostReason: 'PRICE', lostNote: 'n'.repeat(201) });
    expect(note.errors[0]?.extensions.fields).toEqual([
      expect.objectContaining({ path: 'lostNote', rule: 'too_long' }),
    ]);
  });

  it('a stale expectedVersion is VERSION_CONFLICT with the current version, and nothing moves', async () => {
    const deal = await createAs(rep);
    await move(deal.id, 1, 'QUALIFIED');
    const res = await move(deal.id, 1, 'PROPOSAL');
    expect(res.code).toBe('VERSION_CONFLICT');
    expect(res.errors[0]?.extensions.currentVersion).toBe(2);
    expect((await gqlAs<{ deal: DealOut }>(rep, DEAL, { id: deal.id })).data!.deal.stage).toBe(
      'QUALIFIED',
    );
  });

  it("another rep's deal is NOT_FOUND; Viewer is FORBIDDEN", async () => {
    const theirs = await createAs(rep2);
    expect((await move(theirs.id, 1, 'QUALIFIED')).code).toBe('NOT_FOUND');
    const viewer = await signedInAs(app(), 'VIEWER');
    const res = await gqlAs(viewer, MOVE, { id: theirs.id, v: 1, stage: 'QUALIFIED' });
    expect(res.code).toBe('FORBIDDEN');
  });
});

describe('board order and column totals', () => {
  it('beforeId places the card right before another; the board lists by position', async () => {
    const solo = await salesPerson(app(), 'SALES_REP');
    const [a, b, c] = [await createAs(solo), await createAs(solo), await createAs(solo)];
    const moved = await gqlAs<Moved>(solo, MOVE, {
      id: c!.id,
      v: 1,
      stage: 'LEAD',
      beforeId: a!.id,
    });
    expect(moved.code).toBeNull();
    const board = await gqlAs<{
      pipeline: { columns: Array<{ stage: string; deals: { id: string }[] }> };
    }>(solo, PIPELINE);
    expect(board.data!.pipeline.columns[0]!.deals.map((d) => d.id)).toEqual([c!.id, a!.id, b!.id]);
    const between = await gqlAs<Moved>(solo, MOVE, {
      id: c!.id,
      v: 2,
      stage: 'LEAD',
      beforeId: b!.id,
    });
    expect(between.data!.moveDeal.position).toBeGreaterThan(a!.position);
    expect(between.data!.moveDeal.position).toBeLessThan(b!.position);
  });

  it('a beforeId in another column, unknown or outside scope is VALIDATION_ERROR on beforeId', async () => {
    const deal = await createAs(rep);
    const other = await createAs(rep);
    const theirs = await createAs(rep2);
    for (const [stage, beforeId] of [
      ['QUALIFIED', other.id],
      ['LEAD', theirs.id],
      ['LEAD', '64d0000000000000000000ff'],
      ['LEAD', deal.id],
    ] as const) {
      const res = await move(deal.id, 1, stage, { beforeId });
      expect(res.errors[0]?.extensions.fields, `${stage} ${beforeId}`).toEqual([
        expect.objectContaining({ path: 'beforeId', message: 'Not a deal in that column.' }),
      ]);
    }
  });

  it('renumbers a column when two cards share a position, then places the card between them', async () => {
    const solo = await salesPerson(app(), 'SALES_REP');
    const [a, b, c] = [await createAs(solo), await createAs(solo), await createAs(solo)];
    await DealModel.updateMany({ _id: { $in: [a!.id, b!.id] } }, { $set: { position: 0.5 } });
    const res = await gqlAs<Moved>(solo, MOVE, { id: c!.id, v: 1, stage: 'LEAD', beforeId: b!.id });
    expect(res.code).toBeNull();
    const order = await DealModel.find({ _id: { $in: [a!.id, b!.id, c!.id] } })
      .sort({ position: 1 })
      .lean();
    expect(order.map((d) => String(d._id))).toEqual([a!.id, c!.id, b!.id]);
  });

  it('column count / total / weighted cover the scope, weighted rounded per deal then summed', async () => {
    const solo = await salesPerson(app(), 'SALES_REP');
    for (const amount of [7_654_325, 7_654_325, 100]) await createAs(solo, { amount });
    const q = await createAs(solo, { amount: 1_000_001 });
    await gqlAs(solo, MOVE, { id: q.id, v: 1, stage: 'QUALIFIED' });
    const board = await gqlAs<{
      pipeline: {
        columns: Array<{
          stage: string;
          probability: number;
          count: number;
          total: number;
          weighted: number;
        }>;
      };
    }>(solo, PIPELINE);
    const cols = board.data!.pipeline.columns;
    expect(cols.map((c) => c.stage)).toEqual(['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION']);
    // 765,432.5 -> 765,433 twice, 10 -> 10 (summed after rounding: 1,530,876).
    expect(cols[0]).toMatchObject({
      probability: 10,
      count: 3,
      total: 15_308_750,
      weighted: 1_530_876,
    });
    // 250,000.25 -> 250,000.
    expect(cols[1]).toMatchObject({
      probability: 25,
      count: 1,
      total: 1_000_001,
      weighted: 250_000,
    });
    expect(cols[2]).toMatchObject({ count: 0, total: 0, weighted: 0 });
  });
});
