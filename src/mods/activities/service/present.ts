import type { PortCaller } from '../../../core/graphql/context.js';
import type { RecordRef } from '../../../core/ports.js';
import type { Activity as ActivityDto } from '../../../generated/graphql.js';
import { usersPort } from '../../users/index.js';
import type { Activity } from '../db/activity.model.js';
import { type LinkIds, linkRefs, refKey, visibleLinks } from './links.js';

/** A stored activity as read with .lean() (or toObject()). */
export type ActivityRow = Activity & { _id: unknown; createdAt: Date; updatedAt: Date };

const userRef = (refs: ReadonlyMap<string, { id: string; name: string }>, id: string) =>
  refs.get(id) ?? { id, name: 'Unknown user' };

/**
 * Activity DTOs for rows the caller may read: owner/assignee as UserRef (one users query) and
 * links narrowed to the records the caller may read (one ctx.records.describe for the page).
 */
export async function presentAll(
  ctx: PortCaller,
  rows: readonly ActivityRow[],
): Promise<ActivityDto[]> {
  if (!rows.length) return [];
  const people = rows.flatMap((row) =>
    row.assigneeId ? [String(row.ownerId), String(row.assigneeId)] : [String(row.ownerId)],
  );
  const refs = new Map((await usersPort.refsOf(people)).map((ref) => [ref.id, ref]));
  const linked = new Map(
    rows.flatMap((row) => linkRefs(row.links as LinkIds)).map((ref) => [refKey(ref), ref]),
  );
  const readable = new Map<string, RecordRef>(
    (await ctx.records.describe([...linked.values()])).map((ref) => [refKey(ref), ref]),
  );
  return rows.map((row) => ({
    id: String(row._id),
    kind: row.kind,
    subject: row.subject,
    body: row.body ?? '',
    occurredAt: row.occurredAt,
    durationMin: row.durationMin ?? null,
    direction: row.direction ?? null,
    callOutcome: row.callOutcome ?? null,
    dueOn: row.dueOn ?? null,
    doneAt: row.doneAt ?? null,
    assignee: row.assigneeId ? userRef(refs, String(row.assigneeId)) : null,
    links: visibleLinks(row.links as LinkIds, readable),
    owner: userRef(refs, String(row.ownerId)),
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export async function presentOne(ctx: PortCaller, row: ActivityRow): Promise<ActivityDto> {
  const [dto] = await presentAll(ctx, [row]);
  return dto!;
}
