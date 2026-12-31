import type { AuditEventPage } from '../../../generated/graphql.js';
import { AuditEventModel } from '../db/auditEvent.model.js';
import type { AuditFilterData } from '../dto/audit.zod.js';
import { toAuditEventDto, toRecord } from '../dto/event.map.js';

/** The categories a Support Admin may read: sign-in and account events only. */
export const SECURITY_CATEGORIES = ['AUTH', 'ACCOUNT'] as const;

/**
 * Which events a read may return. Required on every read (no default), so a resolver cannot
 * forget it. SECURITY and ACCOUNT return sign-in and account rows only, whatever the filter asks
 * for (slice 0 adds the CRM data categories, which only ALL returns).
 */
export type AuditScope =
  { kind: 'ALL' } | { kind: 'SECURITY' } | { kind: 'ACCOUNT'; userId: string };

type Condition = Record<string, unknown>;

function scopeCondition(scope: AuditScope): Condition {
  if (scope.kind === 'ALL') return {};
  const security = { category: { $in: SECURITY_CATEGORIES } };
  if (scope.kind === 'SECURITY') return security;
  return {
    ...security,
    $or: [{ actorId: scope.userId }, { targetType: 'USER', targetId: scope.userId }],
  };
}

function filterCondition(filter: AuditFilterData): Condition {
  const at: Condition = {};
  if (filter.from) at.$gte = filter.from;
  if (filter.to) at.$lte = filter.to;
  const condition: Condition = {};
  if (Object.keys(at).length) condition.at = at;
  const exact = ['category', 'action', 'actorId', 'outcome'] as const;
  for (const key of exact) {
    if (filter[key] !== undefined) condition[key] = filter[key];
  }
  return condition;
}

export interface PageRequest {
  page: number;
  pageSize: number;
}

/** One page of events, newest first. The scope is ANDed with the filter, never replaced by it. */
export async function findEvents(
  scope: AuditScope,
  filter: AuditFilterData,
  { page, pageSize }: PageRequest,
): Promise<AuditEventPage> {
  const where = { $and: [scopeCondition(scope), filterCondition(filter)] };
  const [docs, total] = await Promise.all([
    AuditEventModel.find(where)
      .sort({ at: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    AuditEventModel.countDocuments(where),
  ]);
  return { items: docs.map((doc) => toAuditEventDto(toRecord(doc))), total, page, pageSize };
}
