import mongoose, { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { AuditEventModel } from '../mods/audit/db/auditEvent.model.js';
import { auditPort } from '../mods/audit/index.js';
import { makeAuditEvent } from './factories/security.js';
import { makeSession, makeUser } from './factories/users.js';
import { useTestDb } from './harness.js';

useTestDb();

describe('every collection has its indexes', () => {
  it('lists the unique, TTL and query indexes', async () => {
    const user = await makeUser();
    await Promise.all([makeSession(user.id), makeAuditEvent()]);
    const names = async (collection: string) =>
      (await mongoose.connection.collection(collection).indexes()).map((index) => ({
        key: Object.keys(index.key).join(','),
        unique: index.unique === true,
        partial: index.partialFilterExpression !== undefined,
        ttl: index.expireAfterSeconds,
      }));
    expect(await names('users')).toEqual(
      expect.arrayContaining([
        { key: 'email', unique: true, partial: false, ttl: undefined },
        { key: 'roleKey,status,name.family', unique: false, partial: false, ttl: undefined },
      ]),
    );
    expect(await names('sessions')).toEqual(
      expect.arrayContaining([
        { key: 'tokenHash', unique: true, partial: false, ttl: undefined },
        { key: 'absoluteExpiresAt', unique: false, partial: false, ttl: 0 },
      ]),
    );
    expect((await names('audit_events')).map((i) => i.key)).toEqual(
      expect.arrayContaining(['at', 'actorId,at', 'category,at']),
    );
    expect((await names('audit_events')).some((i) => i.ttl !== undefined)).toBe(false);
  });
});

describe('audit events are append-only', () => {
  it('insert through the port stores the complete event', async () => {
    const actorId = new Types.ObjectId().toString();
    await auditPort.insert({
      at: new Date(Date.UTC(2026, 11, 24, 1, 0, 0)),
      category: 'ACCOUNT',
      action: 'users.view',
      outcome: 'SUCCESS',
      actorId,
      actorName: 'Maria Lourdes Santos',
      actorRoleKey: 'SUPER_ADMIN',
      targetType: 'USER',
      targetId: new Types.ObjectId().toString(),
      meta: { seconds: 1 },
    });
    const stored = await AuditEventModel.findOne({ actorId }).lean();
    expect(stored).toMatchObject({ action: 'users.view', actorRoleKey: 'SUPER_ADMIN' });
  });

  it('every update and delete through the model throws, and the row is unchanged', async () => {
    const { id, doc } = await makeAuditEvent();
    const attempts: (() => PromiseLike<unknown>)[] = [
      () => AuditEventModel.updateOne({ _id: id }, { $set: { outcome: 'DENIED' } }),
      () => AuditEventModel.updateMany({}, { $set: { outcome: 'DENIED' } }),
      () => AuditEventModel.findOneAndUpdate({ _id: id }, { $set: { action: 'x.y' } }),
      () => AuditEventModel.findByIdAndUpdate(id, { $set: { action: 'x.y' } }),
      () => AuditEventModel.replaceOne({ _id: id }, { at: new Date() }),
      () => AuditEventModel.deleteOne({ _id: id }),
      () => AuditEventModel.deleteMany({}),
      () => AuditEventModel.findOneAndDelete({ _id: id }),
      () => AuditEventModel.findByIdAndDelete(id),
      () => doc.deleteOne(),
      () => doc.set('action', 'users.renamed').save(),
    ];
    for (const attempt of attempts) {
      await expect(Promise.resolve().then(attempt)).rejects.toThrow(/append-only/);
    }
    const stored = await mongoose.connection.collection('audit_events').findOne({ _id: doc._id });
    expect(stored).toMatchObject({ outcome: 'SUCCESS', action: 'users.view' });
  });

  it('refuses meta over 2 KB, more than 50 target ids, unknown fields and categories', async () => {
    await expect(makeAuditEvent({ meta: { note: 'x'.repeat(2100) } })).rejects.toThrow(
      /2048 bytes/,
    );
    const ids = Array.from({ length: 51 }, () => new Types.ObjectId());
    await expect(makeAuditEvent({ targetIds: ids })).rejects.toThrow(/At most 50/);
    await expect(makeAuditEvent({ noteText: 'free text' } as never)).rejects.toThrow(/noteText/);
    await expect(makeAuditEvent({ category: 'DATA' } as never)).rejects.toThrow(/category/);
  });
});
