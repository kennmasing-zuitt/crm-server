import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import type { PortCaller } from '../../../core/module.js';
import type { DealPage } from '../../../generated/graphql.js';
import { manilaDate } from '../../../shared/time/manila.js';
import { DealModel, OPEN_STAGES } from '../db/deal.model.js';
import { loadInScope } from '../db/repo/load.js';
import { type DealRow, mapDeal, mapDeals } from '../dto/deal.map.js';
import type { DealsFilter } from '../dto/deals.zod.js';
import { staleBefore } from './rules.js';
import { dealScope } from './scope.js';

const oid = (id: string) => new Types.ObjectId(id);

/** deal(id): NOT_FOUND when missing or outside the caller's deals:read scope. */
export async function getDeal(ctx: PortCaller, id: string) {
  return mapDeal(ctx, await loadInScope(ctx, 'deals:read', id));
}

/** Mongo conditions for the DealFilter (stale / follow-up due are read-time rules on `now`). */
export function filterConditions(filter: DealsFilter, now: Date): Record<string, unknown>[] {
  const and: Record<string, unknown>[] = [];
  const open = { stage: { $in: [...OPEN_STAGES] } };
  if (filter.stale === true) and.push(open, { lastActivityAt: { $lt: staleBefore(now) } });
  if (filter.stale === false) {
    and.push({
      $or: [{ stage: { $nin: [...OPEN_STAGES] } }, { lastActivityAt: { $gte: staleBefore(now) } }],
    });
  }
  if (filter.followUpDue === true) and.push(open, { followUpOn: { $lte: manilaDate(now) } });
  if (filter.followUpDue === false) {
    and.push({
      $or: [
        { stage: { $nin: [...OPEN_STAGES] } },
        { followUpOn: null },
        { followUpOn: { $gt: manilaDate(now) } },
      ],
    });
  }
  if (filter.companyId) and.push({ companyId: oid(filter.companyId) });
  if (filter.contactId) and.push({ contactIds: oid(filter.contactId) });
  if (filter.ownerId) and.push({ ownerId: oid(filter.ownerId) });
  if (filter.stage) and.push({ stage: filter.stage });
  return and;
}

const badCursor = () =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [{ path: 'cursor', rule: 'invalid', message: 'Not a valid value.' }],
  });

const encodeCursor = (row: Pick<DealRow, '_id' | 'stageChangedAt'>) =>
  Buffer.from(`${row.stageChangedAt.toISOString()}|${String(row._id)}`, 'utf8').toString(
    'base64url',
  );

function decodeCursor(raw: string): Record<string, unknown> {
  const [iso = '', id = ''] = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  const at = new Date(iso);
  if (Number.isNaN(at.getTime()) || !/^[0-9a-f]{24}$/.test(id)) throw badCursor();
  return { $or: [{ stageChangedAt: { $lt: at } }, { stageChangedAt: at, _id: { $lt: oid(id) } }] };
}

/** deals(filter): newest stage change first, keyed by (stageChangedAt, _id); total = all pages. */
export async function listDeals(
  ctx: PortCaller,
  filter: DealsFilter,
  first: number,
  cursor?: string,
  now = new Date(),
): Promise<DealPage> {
  const where = { $and: [await dealScope(ctx, 'deals:read'), ...filterConditions(filter, now)] };
  const page = cursor ? { $and: [...where.$and, decodeCursor(cursor)] } : where;
  const [rows, total] = await Promise.all([
    DealModel.find(page)
      .sort({ stageChangedAt: -1, _id: -1 })
      .limit(first + 1)
      .lean<DealRow[]>(),
    DealModel.countDocuments(where),
  ]);
  const items = rows.slice(0, first);
  const last = items.at(-1);
  return {
    items: await mapDeals(ctx, items, now),
    total,
    nextCursor: rows.length > first && last ? encodeCursor(last) : null,
  };
}
