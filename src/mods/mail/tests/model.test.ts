import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

import { indexesOf } from '../../../test/factories/indexes.js';
import { makeOutboxMessage } from '../../../test/factories/service.js';
import { useTestDb } from '../../../test/harness.js';
import { OutboxMessageModel } from '../db/outboxMessage.model.js';

useTestDb();

describe('outbox_messages model', () => {
  it('has the plan C indexes', async () => {
    expect((await indexesOf(OutboxMessageModel)).map((i) => i.key)).toEqual(
      expect.arrayContaining(['createdAt', 'source.kind,source.id']),
    );
  });

  it('stores HELD with a createdAt and no updatedAt', async () => {
    const { doc } = await makeOutboxMessage();
    expect(doc.status).toBe('HELD');
    expect(doc.createdAt).toBeInstanceOf(Date);
    expect(doc.toObject()).not.toHaveProperty('updatedAt');
    await expect(makeOutboxMessage({ status: 'SENT' } as never)).rejects.toThrow(/status/);
  });

  it('is append-only: every update and delete throws and the row is unchanged', async () => {
    const { id, doc } = await makeOutboxMessage();
    const attempts: (() => PromiseLike<unknown>)[] = [
      () => OutboxMessageModel.updateOne({ _id: id }, { $set: { subject: 'x' } }),
      () => OutboxMessageModel.updateMany({}, { $set: { subject: 'x' } }),
      () => OutboxMessageModel.findOneAndUpdate({ _id: id }, { $set: { subject: 'x' } }),
      () => OutboxMessageModel.replaceOne({ _id: id }, { to: 'a@b.ph' }),
      () => OutboxMessageModel.deleteOne({ _id: id }),
      () => OutboxMessageModel.deleteMany({}),
      () => OutboxMessageModel.findOneAndDelete({ _id: id }),
      () => doc.deleteOne(),
      () => doc.set('subject', 'x').save(),
    ];
    for (const attempt of attempts) {
      await expect(Promise.resolve().then(attempt)).rejects.toThrow(/append-only/);
    }
    const stored = await mongoose.connection
      .collection('outbox_messages')
      .findOne({ _id: doc._id });
    expect(stored?.subject).toBe('Bagong taon, bagong alok');
  });
});
