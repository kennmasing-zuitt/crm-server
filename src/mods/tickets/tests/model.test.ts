import mongoose, { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { indexesOf } from '../../../test/factories/indexes.js';
import {
  makeTicket,
  makeTicketMessage,
  setRoutingPool,
  ticketRef,
} from '../../../test/factories/service.js';
import { useTestDb } from '../../../test/harness.js';
import { TicketModel } from '../db/ticket.model.js';
import { TicketMessageModel } from '../db/ticketMessage.model.js';

useTestDb();

const hash = (c: string) => c.repeat(64);

describe('tickets models', () => {
  it('tickets have the plan C indexes, the CSAT token hash unique where present', async () => {
    expect(await indexesOf(TicketModel)).toEqual(
      expect.arrayContaining([
        { key: 'ref', unique: true, partial: false },
        { key: 'assigneeId,status', unique: false, partial: false },
        { key: 'status,firstResponseDueAt', unique: false, partial: false },
        { key: 'contactId', unique: false, partial: false },
        { key: 'csatTokenHash', unique: true, partial: true },
      ]),
    );
    await makeTicket({ csatTokenHash: hash('a') });
    await expect(makeTicket({ csatTokenHash: hash('a') })).rejects.toThrow(/E11000/);
    await makeTicket();
    await expect(makeTicket()).resolves.toMatchObject({});
  });

  it('the ref has the TCK shape and never changes', async () => {
    await expect(makeTicket({ ref: 'TCK-2026-1' })).rejects.toThrow(/ref/);
    const { id } = await makeTicket();
    await expect(
      TicketModel.updateOne({ _id: id }, { $set: { ref: ticketRef() } }),
    ).rejects.toThrow(/ref is immutable/);
  });

  it('the CSAT token hash is never selected by default; score is 1-5', async () => {
    const { id } = await makeTicket({ csatTokenHash: hash('b') });
    const plain = await TicketModel.findById(id).lean();
    expect(plain).not.toHaveProperty('csatTokenHash');
    const at = new Date();
    await expect(makeTicket({ csat: { score: 6, at } })).rejects.toThrow(/score/);
    await expect(makeTicket({ csat: { score: 0, at } })).rejects.toThrow(/score/);
  });

  it('ticket messages are append-only', async () => {
    const { id, doc } = await makeTicketMessage();
    const body = doc.body;
    const attempts: (() => PromiseLike<unknown>)[] = [
      () => TicketMessageModel.updateOne({ _id: id }, { $set: { body: 'x' } }),
      () => TicketMessageModel.findOneAndUpdate({ _id: id }, { $set: { body: 'x' } }),
      () => TicketMessageModel.deleteMany({}),
      () => doc.set('body', 'edited').save(),
    ];
    for (const attempt of attempts) {
      await expect(Promise.resolve().then(attempt)).rejects.toThrow(/append-only/);
    }
    const stored = await mongoose.connection
      .collection('ticket_messages')
      .findOne({ _id: doc._id });
    expect(stored?.body).toBe(body);
  });

  it('the routing pool holds at most 50 distinct agents', async () => {
    const ids = (n: number) => Array.from({ length: n }, () => new Types.ObjectId().toString());
    const three = ids(3);
    expect((await setRoutingPool(three))?.agentIds.map(String)).toEqual(three);
    await expect(setRoutingPool(ids(51))).rejects.toThrow(/At most 50 distinct agents/);
    await expect(setRoutingPool([three[0]!, three[0]!])).rejects.toThrow(/distinct/);
  });
});
