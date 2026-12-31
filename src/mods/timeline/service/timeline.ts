import type { PortCaller } from '../../../core/graphql/context.js';
import type { RecordRef, RecordRefInput, TimelineEntry } from '../../../core/ports.js';
import { notFoundInScope } from '../../../shared/authz/scope.js';
import { pageFor } from './read.js';

const keyOf = (ref: RecordRefInput) => `${ref.type}:${ref.id}`;

/** A timeline entry as the caller may see it: links to records it cannot read are left out. */
function visible(entry: TimelineEntry, readable: ReadonlySet<string>) {
  const refs: RecordRef[] = entry.refs.filter((ref) => readable.has(keyOf(ref)));
  return {
    id: entry.id,
    at: entry.at,
    kind: entry.kind,
    actorName: entry.actorName,
    subject: readable.has(keyOf(entry.subject)) ? entry.subject : null,
    refs,
    summary: entry.summary,
    meta: Object.entries(entry.meta).map(([key, value]) => ({
      key,
      value: Array.isArray(value) ? value.join(',') : value === null ? null : String(value),
    })),
  };
}

/**
 * timeline(ref): the record must be readable under the caller's own scope (ctx.records.canRead,
 * which goes to the owning module's port); otherwise NOT_FOUND, audited as SCOPE (graft 8).
 */
export async function readTimeline(
  ctx: PortCaller,
  ref: RecordRefInput,
  first: number,
  cursor?: string,
) {
  if (!(await ctx.records.canRead(ref))) throw await notFoundInScope(ctx, 'Record', ref);
  const page = await pageFor(ref, first, cursor);
  const linked = new Map<string, RecordRefInput>();
  for (const entry of page.entries) {
    for (const r of [entry.subject, ...entry.refs])
      linked.set(keyOf(r), { type: r.type, id: r.id });
  }
  const readable = new Set((await ctx.records.describe([...linked.values()])).map(keyOf));
  readable.add(keyOf(ref));
  return {
    items: page.entries.map((entry) => visible(entry, readable)),
    nextCursor: page.nextCursor,
  };
}
