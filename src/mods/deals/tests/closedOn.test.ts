import mongoose from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import { addDays, manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs } from '../../../test/session.js';
import { appOptions, createAs, type DealOut, MOVE, salesPerson } from './helpers.js';

// moveDeal closedOn (DECISIONS 19, item 7): WON/LOST only, today or earlier, not before creation.
const { app } = useTestApp(appOptions());
let rep: Awaited<ReturnType<typeof salesPerson>>;
beforeAll(async () => {
  rep = await salesPerson(app(), 'SALES_REP');
});

const today = () => manilaDate(new Date());
/** A deal of the rep created `days` Manila days ago. */
async function dealCreatedAgo(days: number) {
  const deal = await createAs(rep);
  await mongoose.connection
    .collection('deals')
    .updateOne(
      { _id: new mongoose.Types.ObjectId(deal.id) },
      { $set: { createdAt: manilaInstant(addDays(today(), -days), '09:00') } },
    );
  return deal;
}
const move = (id: string, stage: string, closedOn: string | null, extra = {}) =>
  gqlAs<{ moveDeal: DealOut }>(rep, MOVE, { id, v: 1, stage, closedOn, ...extra });
const fieldOf = (res: Awaited<ReturnType<typeof move>>) =>
  (res.errors[0]?.extensions.fields as Array<{ path: string; message: string }> | undefined)?.[0];

describe('moveDeal closedOn', () => {
  it('WON on an earlier day closes at 12:00 Manila that day', async () => {
    const deal = await dealCreatedAgo(30);
    const on = addDays(today(), -10);
    const res = await move(deal.id, 'WON', on);
    expect(res.errors).toEqual([]);
    expect(res.data!.moveDeal.closedAt).toBe(manilaInstant(on, '12:00').toISOString());
  });

  it('LOST with a close date of today closes at the server time', async () => {
    const deal = await dealCreatedAgo(3);
    const before = Date.now();
    const res = await move(deal.id, 'LOST', today(), { lostReason: 'PRICE' });
    expect(res.errors).toEqual([]);
    expect(Date.parse(res.data!.moveDeal.closedAt!)).toBeGreaterThanOrEqual(before - 1000);
  });

  it('refuses a future date, an open stage and a day before creation (VALIDATION_ERROR closedOn), writing nothing', async () => {
    const deal = await dealCreatedAgo(5);
    const cases: Array<[string, string, string]> = [
      ['WON', addDays(today(), 1), 'Use today or an earlier date.'],
      ['PROPOSAL', today(), 'Only a won or lost deal takes a close date.'],
      ['WON', addDays(today(), -6), 'Use a date on or after the day the deal was created.'],
    ];
    for (const [stage, on, message] of cases) {
      const res = await move(deal.id, stage, on);
      expect(res.code, `${stage} ${on}`).toBe('VALIDATION_ERROR');
      expect(fieldOf(res)).toMatchObject({ path: 'closedOn', message });
    }
    const stored = await mongoose.connection
      .collection('deals')
      .findOne({ _id: new mongoose.Types.ObjectId(deal.id) });
    expect([stored?.stage, stored?.version, stored?.closedAt ?? null]).toEqual(['LEAD', 1, null]);
  });

  it('an impossible date is refused by the Date scalar', async () => {
    const deal = await dealCreatedAgo(1);
    expect((await move(deal.id, 'WON', '2026-02-30')).code).toBe('BAD_USER_INPUT');
  });
});
