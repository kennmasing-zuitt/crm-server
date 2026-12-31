import type { PortCaller } from '../../../core/graphql/context.js';
import type { RecordRefInput } from '../../../core/ports.js';
import { addDays, manilaInstant } from '../../../shared/time/manila.js';
import type { DateRange } from '../../deals/index.js';
import type { ActivitiesPort, ActivityStats, ThreadItem } from '../activities.port.js';
import { ActivityModel } from '../db/activity.model.js';
import { titleOf } from './entries.js';
import { isLinkType, linkedTo } from './list.js';
import type { ActivityRow } from './present.js';
import { activityInScope, activityScope, has, toObjectIds } from './scope.js';

export const MAX_DESCRIBE_IDS = 200;
export const THREAD_MAX = 50;

async function canRead(ctx: PortCaller, id: string): Promise<boolean> {
  if (!has(ctx, 'activities:read')) return false;
  const [oid] = toObjectIds([id]);
  if (!oid) return false;
  const row = await ActivityModel.findById(oid).select('ownerId assigneeId').lean();
  return row ? activityInScope(ctx, 'activities:read', row) : false;
}

async function describe(ctx: PortCaller, ids: readonly string[]) {
  if (!ids.length || !has(ctx, 'activities:read')) return [];
  const wanted = toObjectIds([...new Set(ids)].slice(0, MAX_DESCRIBE_IDS));
  if (!wanted.length) return [];
  const rows = await ActivityModel.find({
    $and: [{ _id: { $in: wanted } }, await activityScope(ctx, 'activities:read')],
  })
    .select('subject')
    .lean<Array<{ _id: unknown; subject: string }>>();
  const byId = new Map(rows.map((r) => [String(r._id), titleOf(r.subject)]));
  return wanted.flatMap((oid) => {
    const title = byId.get(String(oid));
    return title === undefined ? [] : [{ id: String(oid), title }];
  });
}

async function threadFor(
  ctx: PortCaller,
  ref: RecordRefInput,
  limit: number,
): Promise<ThreadItem[]> {
  if (!has(ctx, 'activities:read') || !isLinkType(ref.type) || !toObjectIds([ref.id]).length) {
    return [];
  }
  const n = Math.min(THREAD_MAX, Math.max(1, Math.trunc(limit) || 1));
  const rows = await ActivityModel.find({
    $and: [linkedTo(ref), await activityScope(ctx, 'activities:read')],
  })
    .sort({ occurredAt: -1, _id: -1 })
    .limit(n)
    .lean<ActivityRow[]>();
  return rows.reverse().map((r) => ({
    id: String(r._id),
    kind: r.kind,
    subject: r.subject,
    body: r.body ?? '',
    occurredAt: r.occurredAt,
    direction: r.direction ?? null,
  }));
}

/** Manila calendar range -> [start 00:00, day after end 00:00) instants. */
const instants = (range: DateRange) => ({
  $gte: manilaInstant(range.start),
  $lt: manilaInstant(addDays(range.end, 1)),
});

async function stats(range: DateRange): Promise<ActivityStats> {
  const within = instants(range);
  const [touches, tasksDone] = await Promise.all([
    ActivityModel.countDocuments({ kind: { $ne: 'TASK' }, occurredAt: within }),
    ActivityModel.countDocuments({ kind: 'TASK', doneAt: within }),
  ]);
  return { logged: touches + tasksDone };
}

/** The real ActivitiesPort (activities.port.ts documents every "none" answer). */
export const activitiesPortImpl: ActivitiesPort = { canRead, describe, threadFor, stats };
