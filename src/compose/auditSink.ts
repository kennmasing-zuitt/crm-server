import { auditDefaults, MAX_TARGET_IDS } from '../core/graphql/auditEvent.js';
import type { AuditInput, RequestContext } from '../core/graphql/context.js';
import type { AuditRecordInput } from '../mods/audit/index.js';
import { rolesPort } from '../mods/roles/index.js';
import { displayName } from '../shared/person/name.js';

/** Completes a caller's AuditInput with who, when and where. */
export function toAuditRecord(ctx: RequestContext, event: AuditInput): AuditRecordInput {
  const defaults = auditDefaults(event.action);
  const actor =
    event.actor ??
    (ctx.principal
      ? {
          id: ctx.principal.id,
          name: displayName(ctx.principal.name),
          roleKey: ctx.principal.roleKey,
        }
      : undefined);
  const hasTarget = event.targetId !== undefined || (event.targetIds?.length ?? 0) > 0;
  return {
    at: new Date(),
    category: event.category ?? defaults.category,
    action: event.action,
    outcome: event.outcome,
    reason: event.reason,
    actorId: actor?.id,
    actorName: actor?.name,
    actorRoleKey: actor && rolesPort.isRoleKey(actor.roleKey) ? actor.roleKey : undefined,
    targetType: event.targetType ?? (hasTarget ? defaults.targetType : undefined),
    targetId: event.targetId,
    targetIds: event.targetIds?.slice(0, MAX_TARGET_IDS),
    ip: ctx.ip.slice(0, 45) || undefined,
    userAgent: ctx.userAgent.slice(0, 300) || undefined,
    requestId: ctx.requestId,
    meta: event.meta && Object.keys(event.meta).length ? event.meta : undefined,
  };
}
