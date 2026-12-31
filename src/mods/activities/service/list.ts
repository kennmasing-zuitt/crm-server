import type { PortCaller } from '../../../core/graphql/context.js';
import type { RecordRefInput } from '../../../core/ports.js';
import type { ActivityPage } from '../../../generated/graphql.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { notFoundInScope } from '../../../shared/authz/scope.js';
import { type ActivityKind, ActivityModel } from '../db/activity.model.js';
import { decodeDay, decodeInstant, encodeCursor, pageOf } from './cursor.js';
import { LINK_TYPES, type LinkType } from './links.js';
import { type ActivityRow, presentAll } from './present.js';
import { activityScope, has, toObjectIds } from './scope.js';
import { invalid } from './rules.js';

/** The links field holding a record of each type. */
export const LINK_FIELD: Record<LinkType, string> = {
  CONTACT: 'links.contactIds',
  COMPANY: 'links.companyId',
  DEAL: 'links.dealId',
  TICKET: 'links.ticketId',
};

export const isLinkType = (type: string): type is LinkType =>
  (LINK_TYPES as readonly string[]).includes(type);

/** Mongo filter for the activities linked to `ref` (caller has already checked the type). */
export const linkedTo = (ref: RecordRefInput) => ({
  [LINK_FIELD[ref.type as LinkType]]: toObjectIds([ref.id])[0],
});

/**
 * activities(ref): the record must be readable by the caller (ctx.records, NOT_FOUND otherwise);
 * then the linked activities inside the caller's activities:read scope, newest first.
 */
export async function listForRecord(
  ctx: PortCaller,
  args: { ref: RecordRefInput; kinds?: ActivityKind[]; cursor?: string; first: number },
): Promise<ActivityPage> {
  if (!isLinkType(args.ref.type)) {
    throw invalid([
      {
        path: 'ref.type',
        rule: 'invalid',
        message: 'Only contacts, companies, deals and tickets.',
      },
    ]);
  }
  if (!(await ctx.records.canRead(args.ref))) {
    throw await notFoundInScope(ctx, 'Record', args.ref, 'activities:read');
  }
  const where: Record<string, unknown>[] = [
    linkedTo(args.ref),
    await activityScope(ctx, 'activities:read'),
  ];
  if (args.kinds?.length) where.push({ kind: { $in: args.kinds } });
  if (args.cursor) {
    const after = decodeInstant(args.cursor);
    where.push({
      $or: [{ occurredAt: { $lt: after.at } }, { occurredAt: after.at, _id: { $lt: after.id } }],
    });
  }
  const rows = await ActivityModel.find({ $and: where })
    .sort({ occurredAt: -1, _id: -1 })
    .limit(args.first + 1)
    .lean<ActivityRow[]>();
  const page = pageOf(rows, args.first, (r) => encodeCursor(r.occurredAt.toISOString(), r._id));
  return { items: await presentAll(ctx, page.items), nextCursor: page.nextCursor };
}

/**
 * myTasks: tasks assigned to the caller by due date: open ones soonest first, done ones latest
 * first. An empty page without activities:read.
 */
export async function myTasks(
  ctx: PortCaller,
  args: { open: boolean; cursor?: string; first: number },
): Promise<ActivityPage> {
  const me = requirePrincipal(ctx);
  if (!has(ctx, 'activities:read')) return { items: [], nextCursor: null };
  const dir = args.open ? 1 : -1;
  const where: Record<string, unknown>[] = [
    { kind: 'TASK', assigneeId: toObjectIds([me.id])[0] },
    args.open ? { doneAt: null } : { doneAt: { $ne: null } },
  ];
  if (args.cursor) {
    const after = decodeDay(args.cursor);
    const op = args.open ? '$gt' : '$lt';
    where.push({
      $or: [{ dueOn: { [op]: after.day } }, { dueOn: after.day, _id: { [op]: after.id } }],
    });
  }
  const rows = await ActivityModel.find({ $and: where })
    .sort({ dueOn: dir, _id: dir })
    .limit(args.first + 1)
    .lean<ActivityRow[]>();
  const page = pageOf(rows, args.first, (r) => encodeCursor(r.dueOn ?? '', r._id));
  return { items: await presentAll(ctx, page.items), nextCursor: page.nextCursor };
}
