import { AppError } from '../../../core/errors/AppError.js';
import type { PortCaller } from '../../../core/graphql/context.js';
import { notFoundInScope } from '../../../shared/authz/scope.js';
import { ActivityModel } from '../db/activity.model.js';
import type { ActivityRow } from './present.js';
import { type ActivityKey, activityInScope } from './scope.js';

/**
 * One activity inside the caller's scope for `key`. Missing, malformed and out-of-scope ids are
 * all NOT_FOUND (out of scope audited as SCOPE), never FORBIDDEN.
 */
export async function loadInScope(
  ctx: PortCaller,
  key: ActivityKey,
  id: string,
): Promise<ActivityRow> {
  const row = await ActivityModel.findById(id).lean<ActivityRow>();
  if (!row || !(await activityInScope(ctx, key, row))) {
    throw await notFoundInScope(ctx, 'Activity', { type: 'ACTIVITY', id }, key);
  }
  return row;
}

export function versionConflict(current: number): AppError {
  return new AppError(
    'VERSION_CONFLICT',
    'This activity was changed by someone else. Reload it and try again.',
    { currentVersion: current },
  );
}

/** Optimistic concurrency: the stored version must equal the one the client edited. */
export function checkVersion(row: { version: number }, expected: number): void {
  if (row.version !== expected) throw versionConflict(row.version);
}

/** The ids and fields an entry builder needs from a stored row. */
export const entryOf = (row: ActivityRow) => ({
  id: String(row._id),
  kind: row.kind,
  subject: row.subject,
  occurredAt: row.occurredAt,
  direction: row.direction,
  callOutcome: row.callOutcome,
  durationMin: row.durationMin,
  dueOn: row.dueOn,
  assigneeId: row.assigneeId ? String(row.assigneeId) : null,
});
