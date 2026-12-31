import { describe, expect, it } from 'vitest';

import { fakeContext } from '../../../test/contexts.js';
import { makeUser } from '../../../test/factories/users.js';
import { useTestDb } from '../../../test/harness.js';
import { DealModel } from '../db/deal.model.js';
import { createDeal } from '../service/create.js';
import { moveDeal } from '../service/move.js';

// No change without its timeline entry: when the entry cannot be written, the deal write aborts
// with it (one transaction).
useTestDb();

async function callerWithBrokenTimeline() {
  const user = await makeUser({ roleKey: 'SALES_REP', fields: { team: 'NCR' } });
  let failing = false;
  const { ctx } = fakeContext({
    principal: {
      id: user.id,
      email: user.email,
      roleKey: user.roleKey,
      name: { given: 'Carmela', family: 'Villanueva' },
      team: 'NCR',
      lastSignInAt: null,
    },
    permissions: new Set(['deals:read', 'deals:write']),
    scopes: new Map([
      ['deals:read', 'OWN'],
      ['deals:write', 'OWN'],
    ]),
    teamMemberIds: async () => [user.id],
    records: { canRead: async () => true, describe: async () => [] },
    timeline: {
      add: async () => {
        if (failing) throw new Error('timeline down');
        return {} as never;
      },
      addMany: async () => 0,
    },
  });
  return { ctx, fail: () => (failing = true) };
}

describe('deal writes and their timeline entry share one transaction', () => {
  it('createDeal leaves no deal behind when the entry fails', async () => {
    const { ctx, fail } = await callerWithBrokenTimeline();
    fail();
    const input = {
      title: 'Atomic',
      amount: 1,
      stage: 'LEAD' as const,
      companyId: '64d0000000000000000000aa',
      contactIds: [],
    };
    await expect(createDeal(ctx, input)).rejects.toThrow('timeline down');
    expect(await DealModel.countDocuments({ title: 'Atomic' })).toBe(0);
  });

  it('moveDeal keeps the old stage and version when the entry fails', async () => {
    const { ctx, fail } = await callerWithBrokenTimeline();
    const input = {
      title: 'Atomic move',
      amount: 1,
      stage: 'LEAD' as const,
      companyId: '64d0000000000000000000aa',
      contactIds: [],
    };
    const deal = await createDeal(ctx, input);
    fail();
    await expect(moveDeal(ctx, { id: deal.id, stage: 'WON', expectedVersion: 1 })).rejects.toThrow(
      'timeline down',
    );
    const row = await DealModel.findById(deal.id).lean();
    expect(row).toMatchObject({ stage: 'LEAD', version: 1 });
    expect(row?.closedAt).toBeUndefined();
  });
});
