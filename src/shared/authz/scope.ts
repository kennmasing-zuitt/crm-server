import { Types } from 'mongoose';

import { AppError } from '../../core/errors/AppError.js';
import type { PortCaller } from '../../core/graphql/context.js';
import type { RecordRefInput } from '../../core/ports.js';

/** What a scope check needs of the request (a RequestContext or any PortCaller). */
export type ScopeCaller = Pick<
  PortCaller,
  'requestId' | 'principal' | 'permissions' | 'scopes' | 'teamMemberIds' | 'audit'
>;

const forbidden = () => new AppError('FORBIDDEN', 'You do not have access to this.');

const toObjectIds = (ids: readonly string[]) =>
  ids.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));

/** Audits a refusal: graft 7 (category SECURITY, reason PERMISSION | SCOPE | RANK). */
export async function auditDenied(
  ctx: Pick<PortCaller, 'audit'>,
  reason: 'PERMISSION' | 'SCOPE' | 'RANK',
  detail: { key?: string; target?: RecordRefInput; targetUserId?: string },
): Promise<void> {
  const meta: Record<string, string> = {};
  if (detail.key) meta.key = detail.key;
  if (detail.target) meta.recordType = detail.target.type;
  await ctx.audit({
    action: `security.denied-${reason.toLowerCase()}`,
    outcome: 'DENIED',
    reason,
    category: 'SECURITY',
    targetType: detail.targetUserId ? 'USER' : detail.target ? 'RECORD' : undefined,
    targetId: detail.targetUserId ?? detail.target?.id,
    meta,
  });
}

/**
 * The repository filter for `key` under the caller's scope (plan C section 4):
 * ALL -> {}; TEAM -> { [ownerField]: { $in: team member ids } }; OWN -> { [ownerField]: my id }.
 * A caller without the key gets FORBIDDEN (audited DENIED, reason PERMISSION): the guard checks
 * only the field's own key, so a service asking for a second key lands here.
 * Every scoped repository read takes this filter; scope never lives only in a resolver or the UI.
 */
export async function scopeFilter(
  ctx: ScopeCaller,
  key: string,
  ownerField: string,
): Promise<Record<string, unknown>> {
  const scope = ctx.scopes.get(key);
  const principal = ctx.principal;
  if (!scope || !principal) {
    await auditDenied(ctx, 'PERMISSION', { key });
    throw forbidden();
  }
  if (scope === 'ALL') return {};
  if (scope === 'OWN') return { [ownerField]: new Types.ObjectId(principal.id) };
  const team = await ctx.teamMemberIds();
  const ids = team.includes(principal.id) ? team : [...team, principal.id];
  return { [ownerField]: { $in: toObjectIds(ids) } };
}

/** True when a loaded record's owner is inside the caller's scope for `key`. */
export async function ownerInScope(
  ctx: ScopeCaller,
  key: string,
  ownerId: string | null | undefined,
): Promise<boolean> {
  const scope = ctx.scopes.get(key);
  const principal = ctx.principal;
  if (!scope || !principal) return false;
  if (scope === 'ALL') return true;
  if (!ownerId) return false;
  if (scope === 'OWN') return ownerId === principal.id;
  return ownerId === principal.id || (await ctx.teamMemberIds()).includes(ownerId);
}

/**
 * A single record that is missing or outside the caller's scope: audits DENIED (reason SCOPE)
 * and returns NOT_FOUND, never FORBIDDEN, so ids outside scope are indistinguishable from
 * unknown ones (graft 8). Usage: `throw await notFoundInScope(ctx, 'Deal', ref)`.
 */
export async function notFoundInScope(
  ctx: Pick<PortCaller, 'audit'>,
  what: string,
  target: RecordRefInput,
  key?: string,
): Promise<AppError> {
  await auditDenied(ctx, 'SCOPE', { key, target });
  return new AppError('NOT_FOUND', `${what} not found.`);
}
