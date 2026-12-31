import type { ClientSession, UpdateQuery } from 'mongoose';
import { Types } from 'mongoose';

import { AppError } from '../../../../core/errors/AppError.js';
import type { PortCaller } from '../../../../core/module.js';
import { notFoundInScope } from '../../../../shared/authz/scope.js';
import type { DealRow } from '../../dto/deal.map.js';
import { type Deal, DealModel } from '../deal.model.js';
import { dealScope, type DealKey } from '../../service/scope.js';

/** One deal inside the caller's scope of `key`, or null (unknown, malformed or out of scope). */
export async function findInScope(
  ctx: PortCaller,
  key: DealKey,
  id: string,
  session?: ClientSession,
): Promise<DealRow | null> {
  if (!Types.ObjectId.isValid(id)) return null;
  const scope = await dealScope(ctx, key);
  return DealModel.findOne({ _id: new Types.ObjectId(id), ...scope })
    .session(session ?? null)
    .lean<DealRow>();
}

/** As findInScope, but a miss is NOT_FOUND (audited SCOPE), never FORBIDDEN (graft 8). */
export async function loadInScope(
  ctx: PortCaller,
  key: DealKey,
  id: string,
  session?: ClientSession,
): Promise<DealRow> {
  const row = await findInScope(ctx, key, id, session);
  if (!row) throw await notFoundInScope(ctx, 'Deal', { type: 'DEAL', id }, key);
  return row;
}

export const versionConflict = (currentVersion: number) =>
  new AppError('VERSION_CONFLICT', 'This deal was changed by someone else. Reload and try again.', {
    currentVersion,
  });

/**
 * Applies `update` only when the deal is still at `expectedVersion` and inside the caller's
 * deals:write scope, and bumps the version, atomically. A miss is NOT_FOUND (gone or out of
 * scope) or VERSION_CONFLICT with the current version.
 */
export async function updateVersioned(
  ctx: PortCaller,
  id: string,
  expectedVersion: number,
  update: UpdateQuery<Deal>,
  session: ClientSession,
): Promise<DealRow> {
  const scope = await dealScope(ctx, 'deals:write');
  const row = await DealModel.findOneAndUpdate(
    { _id: new Types.ObjectId(id), version: expectedVersion, ...scope },
    { ...update, $inc: { version: 1 } },
    { returnDocument: 'after', runValidators: true, session },
  ).lean<DealRow>();
  if (row) return row;
  const current = await loadInScope(ctx, 'deals:write', id, session);
  throw versionConflict(current.version);
}

/** An update without a version check from the caller (follow-up, reassign): still bumps it. */
export async function updateLoaded(
  row: DealRow,
  update: UpdateQuery<Deal>,
  session: ClientSession,
): Promise<DealRow> {
  const next = await DealModel.findOneAndUpdate(
    { _id: row._id, version: row.version },
    { ...update, $inc: { version: 1 } },
    { returnDocument: 'after', runValidators: true, session },
  ).lean<DealRow>();
  // Another write landed between the read and this update, inside our transaction's window.
  if (!next) throw versionConflict(row.version + 1);
  return next;
}
