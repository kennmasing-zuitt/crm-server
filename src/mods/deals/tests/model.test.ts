import { describe, expect, it } from 'vitest';

import { indexesOf } from '../../../test/factories/indexes.js';
import { makeDeal } from '../../../test/factories/pipeline.js';
import { useTestDb } from '../../../test/harness.js';
import { DealModel, STAGE_PROBABILITY } from '../db/deal.model.js';

useTestDb();

describe('deals model', () => {
  it('has the plan C indexes plus contactIds (Deals panel on a contact)', async () => {
    expect((await indexesOf(DealModel)).map((i) => i.key)).toEqual(
      expect.arrayContaining([
        'stage,ownerId,position',
        'ownerId,stage,lastActivityAt',
        'expectedCloseOn,stage',
        'companyId',
        'contactIds',
        'searchTokens',
        'stage,closedAt,_id',
      ]),
    );
  });

  it('stage probabilities are DECISIONS row 11', () => {
    expect(STAGE_PROBABILITY).toEqual({
      LEAD: 10,
      QUALIFIED: 25,
      PROPOSAL: 50,
      NEGOTIATION: 75,
      WON: 100,
      LOST: 0,
    });
  });

  it('defaults lastActivityAt and stageChangedAt to the creation instant', async () => {
    const { doc } = await makeDeal();
    expect(doc.lastActivityAt).toBeInstanceOf(Date);
    expect(doc.stageChangedAt).toBeInstanceOf(Date);
    expect(doc.version).toBe(1);
  });

  it('amount is whole centavos within 0..10^13', async () => {
    await expect(makeDeal({ amount: 100.5 })).rejects.toThrow(/whole centavos/);
    await expect(makeDeal({ amount: -1 })).rejects.toThrow(/amount/);
    await expect(makeDeal({ amount: 10_000_000_000_001 })).rejects.toThrow(/amount/);
    await expect(makeDeal({ amount: 10_000_000_000_000 })).resolves.toMatchObject({});
  });

  it('LOST needs a reason from the fixed list; other stages keep none', async () => {
    await expect(makeDeal({ stage: 'LOST' })).rejects.toThrow(/lostReason is required/);
    await expect(makeDeal({ stage: 'LOST', lostReason: 'BAD_LUCK' } as never)).rejects.toThrow(
      /lostReason/,
    );
    await expect(makeDeal({ stage: 'WON', lostReason: 'PRICE' })).rejects.toThrow(
      /only kept for a LOST deal/,
    );
    const { doc } = await makeDeal({ stage: 'LOST', lostReason: 'NO_BUDGET', lostNote: 'Q2' });
    expect(doc.lostReason).toBe('NO_BUDGET');
  });

  it('refuses more than 10 contacts, a bad follow-up date and unknown fields', async () => {
    const ids = Array.from({ length: 11 }, () => DealModel.base.Types.ObjectId.createFromTime(1));
    await expect(makeDeal({ contactIds: ids })).rejects.toThrow(/At most 10 contacts/);
    await expect(makeDeal({ followUpOn: '2026-13-01x' })).rejects.toThrow(/followUpOn/);
    await expect(makeDeal({ probability: 30 } as never)).rejects.toThrow(/probability/);
  });
});
