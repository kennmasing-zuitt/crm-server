import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import { withTransaction } from '../../../core/db/transaction.js';
import type { Activity as ActivityDto } from '../../../generated/graphql.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { ActivityModel } from '../db/activity.model.js';
import type { UpdateActivityData } from '../dto/activity.zod.js';
import { updatedEntry } from './entries.js';
import { entryLinks, type LinkIds } from './links.js';
import { checkVersion, entryOf, loadInScope, versionConflict } from './load.js';
import { checkAssignee, type WriteCaller } from './log.js';
import { presentOne, type ActivityRow } from './present.js';
import { kindFields } from './rules.js';

const EDITABLE = [
  'subject',
  'body',
  'occurredAt',
  'durationMin',
  'direction',
  'callOutcome',
  'dueOn',
  'assigneeId',
] as const;

const same = (a: unknown, b: unknown) => {
  const norm = (v: unknown) =>
    v instanceof Date ? v.getTime() : v instanceof Types.ObjectId ? String(v) : (v ?? null);
  return norm(a) === norm(b);
};

/**
 * updateActivity: replaces the editable fields (kind and links are fixed). occurredAt and
 * assigneeId keep their stored values when left out; the other optional fields are cleared.
 * Unchanged input writes nothing. A done task keeps its due date and assignee (TASK_STATE).
 */
export async function updateActivity(
  ctx: WriteCaller,
  args: { id: string; expectedVersion: number; input: UpdateActivityData },
  now = new Date(),
): Promise<ActivityDto> {
  const me = requirePrincipal(ctx);
  const row = await loadInScope(ctx, 'activities:write', args.id);
  checkVersion(row, args.expectedVersion);
  const defaults = {
    occurredAt: row.occurredAt,
    assigneeId: row.assigneeId ? String(row.assigneeId) : me.id,
  };
  const fields = kindFields(row.kind, args.input, defaults, now);
  const next: Record<string, unknown> = {
    subject: args.input.subject,
    body: args.input.body,
    ...fields,
  };
  const changed = EDITABLE.filter((f) => !same(row[f as keyof ActivityRow], next[f]));
  if (!changed.length) return presentOne(ctx, row);
  if (row.doneAt && (changed.includes('dueOn') || changed.includes('assigneeId'))) {
    throw new AppError('TASK_STATE', 'A done task keeps its due date and assignee.');
  }
  if (changed.includes('assigneeId')) await checkAssignee(me.id, String(next.assigneeId));
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, ''> = {};
  for (const f of changed) {
    if (next[f] === undefined) $unset[f] = '';
    else $set[f] = f === 'assigneeId' ? new Types.ObjectId(String(next[f])) : next[f];
  }
  const links = await entryLinks(ctx, row.links as LinkIds);
  const updated = await withTransaction(async (session) => {
    const doc = await ActivityModel.findOneAndUpdate(
      { _id: row._id, version: args.expectedVersion },
      { $set, ...(Object.keys($unset).length ? { $unset } : {}), $inc: { version: 1 } },
      { returnDocument: 'after', session, runValidators: true },
    ).lean<ActivityRow>();
    if (!doc) throw versionConflict(args.expectedVersion + 1);
    const openTask = doc.kind === 'TASK' && !doc.doneAt;
    await ctx.timeline.add(updatedEntry(entryOf(doc), links, changed, openTask), { session });
    return doc;
  });
  return presentOne(ctx, updated);
}
