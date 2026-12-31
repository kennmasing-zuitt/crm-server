import { Types } from 'mongoose';

import { type AuditEvent, AuditEventModel } from '../../mods/audit/db/auditEvent.model.js';

/** Inserts one audit event. */
export async function makeAuditEvent(fields: Partial<AuditEvent> = {}) {
  const doc = await AuditEventModel.create({
    at: new Date(),
    category: 'ACCOUNT',
    action: 'users.view',
    outcome: 'SUCCESS',
    actorId: new Types.ObjectId(),
    actorName: 'Jose Ramon Dela Cruz',
    actorRoleKey: 'REGULAR_ADMIN',
    ...fields,
  });
  return { id: String(doc._id), doc };
}
