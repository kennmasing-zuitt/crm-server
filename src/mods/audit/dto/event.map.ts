import type { AuditEvent as AuditEventDto } from '../../../generated/graphql.js';
import { rolesPort } from '../../roles/index.js';
import type { AuditRecord } from '../audit.port.js';
import type { AuditEvent } from '../db/auditEvent.model.js';

const str = (value: unknown) => (value == null ? undefined : String(value));
const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);

/** A stored document (lean) as the port's AuditRecord. */
export function toRecord(doc: AuditEvent & { _id: unknown }): AuditRecord {
  return {
    id: String(doc._id),
    at: doc.at,
    category: doc.category,
    action: doc.action,
    outcome: doc.outcome,
    reason: doc.reason ?? undefined,
    actorId: str(doc.actorId),
    actorName: doc.actorName ?? undefined,
    actorRoleKey: doc.actorRoleKey ?? undefined,
    targetType: doc.targetType ?? undefined,
    targetId: str(doc.targetId),
    targetIds: doc.targetIds?.map(String),
    ip: doc.ip ?? undefined,
    userAgent: doc.userAgent ?? undefined,
    requestId: doc.requestId ?? undefined,
    meta: (doc.meta as Record<string, unknown> | undefined) ?? undefined,
  };
}

/**
 * The GraphQL AuditEvent of a record. Names are the snapshots taken when the event was written;
 * the user agent, request id and raw meta never leave the server.
 */
export function toAuditEventDto(record: AuditRecord): AuditEventDto {
  const meta = record.meta ?? {};
  return {
    id: record.id,
    at: record.at,
    category: record.category,
    action: record.action,
    outcome: record.outcome,
    reason: record.reason ?? null,
    actorId: record.actorId ?? null,
    actorName: record.actorName ?? null,
    actorRoleLabel: record.actorRoleKey ? rolesPort.labelOf(record.actorRoleKey) : null,
    targetType: record.targetType ?? null,
    targetId: record.targetId ?? null,
    targetLabel: text(meta.targetLabel),
    ip: record.ip ?? null,
  };
}
