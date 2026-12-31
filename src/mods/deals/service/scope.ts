import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import type { PortCaller, Scope } from '../../../core/module.js';
import { auditDenied, scopeFilter } from '../../../shared/authz/scope.js';

export type PipelineScope = 'MINE' | 'TEAM' | 'ALL';
export type DealKey = 'deals:read' | 'deals:write' | 'deals:reassign' | 'forecast:read';

const WIDTH: Record<Scope, number> = { OWN: 1, TEAM: 2, ALL: 3 };
const ASKED: Record<PipelineScope, number> = { MINE: 1, TEAM: 2, ALL: 3 };

/** The repository filter for one deals key under the caller's own scope (owner = ownerId). */
export const dealScope = (ctx: PortCaller, key: DealKey) => scopeFilter(ctx, key, 'ownerId');

/**
 * The filter for a board/forecast scope the caller asked for (MINE / TEAM / ALL). Asking wider
 * than the caller's own scope of `key` is FORBIDDEN (audited DENIED, reason SCOPE). MINE = owner
 * is me; TEAM = owners on my team (me included); ALL = no owner condition.
 */
export async function askedScope(
  ctx: PortCaller,
  key: DealKey,
  asked: PipelineScope,
): Promise<Record<string, unknown>> {
  const own = ctx.scopes.get(key);
  if (!own || !ctx.principal) return dealScope(ctx, key); // throws FORBIDDEN, audited
  if (ASKED[asked] > WIDTH[own]) {
    await auditDenied(ctx, 'SCOPE', { key });
    throw new AppError('FORBIDDEN', 'You do not have access to this.');
  }
  const me = ctx.principal.id;
  if (asked === 'ALL') return {};
  if (asked === 'MINE') return { ownerId: new Types.ObjectId(me) };
  const team = await ctx.teamMemberIds();
  const ids = [...new Set([...team, me])].filter((id) => Types.ObjectId.isValid(id));
  return { ownerId: { $in: ids.map((id) => new Types.ObjectId(id)) } };
}
