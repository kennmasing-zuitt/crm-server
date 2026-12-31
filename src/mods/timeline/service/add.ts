import type {
  RecordRef,
  SystemActor,
  TimelineActor,
  TimelineEntry,
  TimelineEntryInput,
  TimelineWriter,
  WriteOptions,
} from '../../../core/ports.js';
import type { TimelineHook } from '../../../core/providers.js';
import { TIMELINE_LIMITS, TimelineEntryModel } from '../db/timelineEntry.model.js';
import { TimelineEntryIn } from '../dto/entry.zod.js';
import type { TimelineKind } from '../kinds.js';
import { toEntry } from './map.js';

const keyOf = (ref: { type: string; id: string }) => `${ref.type}:${ref.id}`;

/** Validates one entry; a bad entry is a bug in the calling module, so it throws (INTERNAL_ERROR). */
function prepare(actor: TimelineActor | SystemActor, input: TimelineEntryInput, now: Date) {
  const result = TimelineEntryIn.safeParse(input);
  if (!result.success) {
    const where = result.error.issues.map((i) => i.path.join('.') || '(entry)').join(', ');
    throw new Error(`Timeline entry rejected (${where}).`);
  }
  const entry = result.data;
  const refs: RecordRef[] = [];
  const seen = new Set<string>();
  for (const ref of [entry.subject, ...entry.refs]) {
    if (seen.has(keyOf(ref))) continue;
    seen.add(keyOf(ref));
    refs.push(ref as RecordRef);
  }
  if (refs.length > TIMELINE_LIMITS.refsMax) {
    throw new Error(`Timeline entry rejected (refs: more than ${TIMELINE_LIMITS.refsMax}).`);
  }
  return {
    at: entry.at ?? now,
    kind: entry.kind as TimelineKind,
    actorId: actor.id,
    actorName: actor.name.slice(0, TIMELINE_LIMITS.actorName),
    subject: { type: entry.subject.type, id: entry.subject.id },
    refs,
    summary: entry.summary,
    meta: entry.meta,
  };
}

async function runHooks(
  hooks: readonly TimelineHook[],
  entries: TimelineEntry[],
  options: WriteOptions,
) {
  for (const entry of entries) for (const hook of hooks) await hook(entry, options);
}

/**
 * The writer behind ctx.timeline (and SeedContext.timelineAs): inserts inside the caller's
 * transaction, then runs every timeline hook in the same transaction, so there is no entry
 * without the change and no change without the entry.
 */
export function writerFor(
  actor: TimelineActor | SystemActor,
  hooks: readonly TimelineHook[],
): TimelineWriter {
  return {
    async add(input, options) {
      const [doc] = await TimelineEntryModel.create([prepare(actor, input, new Date())], {
        session: options.session,
      });
      const entry = toEntry(doc!.toObject());
      await runHooks(hooks, [entry], options);
      return entry;
    },
    async addMany(inputs, options) {
      if (!inputs.length) return 0;
      const now = new Date();
      const docs = await TimelineEntryModel.insertMany(
        inputs.map((input) => prepare(actor, input, now)),
        { session: options.session },
      );
      await runHooks(
        hooks,
        docs.map((doc) => toEntry(doc.toObject())),
        options,
      );
      return docs.length;
    },
  };
}
