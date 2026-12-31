import { Types } from 'mongoose';

import type { PortCaller, SearchHit } from '../../../core/module.js';
import { manilaDate } from '../../../shared/time/manila.js';
import { DealModel, OPEN_STAGES } from '../db/deal.model.js';
import { findInScope } from '../db/repo/load.js';
import { type DealRow, mapDeals } from '../dto/deal.map.js';
import { staleBefore } from './rules.js';
import { dealScope } from './scope.js';
import { prefixCondition } from './tokens.js';

// The read side of DealsPort. Every method answers its "none" case for a caller without
// deals:read (no audit: a port probe is not a refusal the caller asked for).

const MAX_DESCRIBE = 200;
const MAX_SEARCH = 8;
const DEFAULT_LIMIT = 50;

const holdsRead = (ctx: PortCaller) => !!ctx.principal && ctx.scopes.has('deals:read');
const clamp = (limit: number | undefined, max: number) =>
  Math.max(1, Math.min(max, Math.trunc(limit ?? max)));

export async function canRead(ctx: PortCaller, id: string): Promise<boolean> {
  if (!holdsRead(ctx)) return false;
  return !!(await findInScope(ctx, 'deals:read', id));
}

export async function describe(ctx: PortCaller, ids: readonly string[]) {
  if (!holdsRead(ctx) || !ids.length) return [];
  const valid = [...new Set(ids)].filter((id) => Types.ObjectId.isValid(id)).slice(0, MAX_DESCRIBE);
  const rows = await DealModel.find({
    _id: { $in: valid.map((id) => new Types.ObjectId(id)) },
    ...(await dealScope(ctx, 'deals:read')),
  })
    .select('title')
    .lean();
  const titles = new Map(rows.map((row) => [String(row._id), row.title]));
  return ids.flatMap((id) => {
    const title = titles.get(id);
    return title === undefined ? [] : [{ id, title }];
  });
}

/** Title-word prefix search in scope; subtitle = the company name when the caller may read it. */
export async function search(ctx: PortCaller, q: string, first: number): Promise<SearchHit[]> {
  const condition = prefixCondition(q);
  if (!holdsRead(ctx) || !condition) return [];
  const rows = await DealModel.find({ ...condition, ...(await dealScope(ctx, 'deals:read')) })
    .collation({ locale: 'en', strength: 2 })
    .sort({ title: 1, _id: 1 })
    .limit(clamp(first, MAX_SEARCH))
    .select('title companyId')
    .lean();
  const companies = await ctx.records.describe(
    rows.map((row) => ({ type: 'COMPANY' as const, id: String(row.companyId) })),
  );
  const names = new Map(companies.map((ref) => [ref.id, ref.title]));
  return rows.map((row) => ({
    type: 'DEAL',
    id: String(row._id),
    title: row.title,
    subtitle: names.get(String(row.companyId)) ?? null,
  }));
}

/** Open stale deals in scope, oldest lastActivityAt first. */
export async function staleFor(ctx: PortCaller, limit?: number, now = new Date()) {
  if (!holdsRead(ctx)) return [];
  const rows = await DealModel.find({
    ...(await dealScope(ctx, 'deals:read')),
    stage: { $in: [...OPEN_STAGES] },
    lastActivityAt: { $lt: staleBefore(now) },
  })
    .sort({ lastActivityAt: 1, _id: 1 })
    .limit(clamp(limit ?? DEFAULT_LIMIT, 200))
    .lean<DealRow[]>();
  return mapDeals(ctx, rows, now);
}

/** Open deals in scope whose follow-up date is today or earlier (Manila), earliest first. */
export async function followUpsDue(ctx: PortCaller, limit?: number, now = new Date()) {
  if (!holdsRead(ctx)) return [];
  const rows = await DealModel.find({
    ...(await dealScope(ctx, 'deals:read')),
    stage: { $in: [...OPEN_STAGES] },
    followUpOn: { $lte: manilaDate(now) },
  })
    .sort({ followUpOn: 1, _id: 1 })
    .limit(clamp(limit ?? DEFAULT_LIMIT, 200))
    .lean<DealRow[]>();
  return mapDeals(ctx, rows, now);
}
