import { Types } from 'mongoose';

import type { TimelineEntry, WriteOptions } from '../../../core/module.js';
import { isCalendarDate } from '../../../shared/time/manila.js';
import { DealModel, DEAL_LIMITS } from '../db/deal.model.js';

/**
 * The customer-touch kinds (activity: true in src/mods/timeline/kinds.ts, which deals may not
 * import). tests/hook.test.ts proves this list equals contract/timeline-kinds.json.
 */
export const TOUCH_KINDS: readonly string[] = [
  'EMAIL_LOGGED',
  'CALL_LOGGED',
  'MEETING_LOGGED',
  'NOTE_LOGGED',
  'TASK_COMPLETED',
  'TICKET_REPLIED',
];

/** A touch dated later than this past "now" is a scheduled one, not a touch yet (Pipedrive). */
const FUTURE_SKEW_MS = 60_000;

const dealIdsOf = (entry: TimelineEntry) =>
  entry.refs
    .filter((ref) => ref.type === 'DEAL' && Types.ObjectId.isValid(ref.id))
    .map((ref) => new Types.ObjectId(ref.id));

const dueOnOf = (entry: TimelineEntry): string | null => {
  const dueOn = entry.meta.dueOn;
  return typeof dueOn === 'string' && isCalendarDate(dueOn) ? dueOn : null;
};

/**
 * dealsPort.onTimeline, inside the writer's transaction. On every DEAL in entry.refs:
 * a touch kind moves lastActivityAt to entry.at (never backwards, never into the future);
 * TASK_CREATED adds {taskId, dueOn} to openTasks (earliest 100 kept); ACTIVITY_UPDATED with a
 * dueOn moves that task; TASK_COMPLETED removes it. Hook writes never bump `version`: they are
 * not edits of the deal, so a board drag right after logging a call does not conflict.
 */
export async function onTimeline(entry: TimelineEntry, { session }: WriteOptions): Promise<void> {
  const ids = dealIdsOf(entry);
  if (!ids.length) return;
  const at = entry.at;
  if (TOUCH_KINDS.includes(entry.kind) && at.getTime() <= Date.now() + FUTURE_SKEW_MS) {
    await DealModel.updateMany(
      { _id: { $in: ids }, lastActivityAt: { $lt: at } },
      { $set: { lastActivityAt: at } },
      { session },
    );
  }
  if (entry.subject.type !== 'ACTIVITY' || !Types.ObjectId.isValid(entry.subject.id)) return;
  const taskId = new Types.ObjectId(entry.subject.id);
  const dueOn = dueOnOf(entry);
  if (entry.kind === 'TASK_CREATED' && dueOn) {
    await DealModel.updateMany(
      { _id: { $in: ids }, 'openTasks.taskId': { $ne: taskId } },
      {
        $push: {
          openTasks: {
            $each: [{ taskId, dueOn }],
            $sort: { dueOn: 1 },
            $slice: DEAL_LIMITS.openTasks,
          },
        },
      },
      { session },
    );
  } else if (entry.kind === 'ACTIVITY_UPDATED' && dueOn) {
    await DealModel.updateMany(
      { _id: { $in: ids }, 'openTasks.taskId': taskId },
      { $set: { 'openTasks.$.dueOn': dueOn } },
      { session },
    );
  } else if (entry.kind === 'TASK_COMPLETED') {
    await DealModel.updateMany(
      { _id: { $in: ids } },
      { $pull: { openTasks: { taskId } } },
      { session },
    );
  }
}
