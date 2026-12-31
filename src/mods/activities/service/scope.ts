import { Types } from 'mongoose';

import type { PortCaller } from '../../../core/graphql/context.js';
import { ownerInScope, scopeFilter } from '../../../shared/authz/scope.js';

export type ActivityKey = 'activities:read' | 'activities:write';

/**
 * The repository filter for an activities key (plan C section 4): an activity is inside the
 * caller's scope when its owner (who logged it) or, for a task, its assignee is. ALL -> {};
 * OWN -> owner or assignee is me; TEAM -> owner or assignee is on my team. Without the key:
 * FORBIDDEN, audited (scopeFilter). Ports check `has()` first to answer their "none" case.
 */
export async function activityScope(
  ctx: PortCaller,
  key: ActivityKey,
): Promise<Record<string, unknown>> {
  const byOwner = await scopeFilter(ctx, key, 'ownerId');
  if (Object.keys(byOwner).length === 0) return {};
  const byAssignee = await scopeFilter(ctx, key, 'assigneeId');
  return { $or: [byOwner, byAssignee] };
}

/** True when the caller holds the key at any scope. */
export const has = (ctx: Pick<PortCaller, 'scopes' | 'principal'>, key: ActivityKey) =>
  Boolean(ctx.principal && ctx.scopes.get(key));

/** A loaded activity inside the caller's scope for `key` (same rule as activityScope). */
export async function activityInScope(
  ctx: PortCaller,
  key: ActivityKey,
  doc: { ownerId: unknown; assigneeId?: unknown },
): Promise<boolean> {
  if (await ownerInScope(ctx, key, String(doc.ownerId))) return true;
  return doc.assigneeId != null && ownerInScope(ctx, key, String(doc.assigneeId));
}

/** Valid ObjectIds only, as ObjectIds (malformed ids are treated as unknown). */
export const toObjectIds = (ids: readonly string[]) =>
  ids
    .filter((id) => Types.ObjectId.isValid(id) && id.length === 24)
    .map((id) => new Types.ObjectId(id));
