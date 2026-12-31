import { Types, type ClientSession } from 'mongoose';

import type { RecordRef, TimelineWriter } from '../../../core/ports.js';
import { ACTIVITY_LIMITS, type ActivityKind, ActivityModel } from '../db/activity.model.js';
import { completedEntry, loggedEntry } from './entries.js';
import type { LinkIds } from './links.js';
import { entryOf } from './load.js';
import type { ActivityRow } from './present.js';
import type { KindFields } from './rules.js';

/** A validated new activity: links already checked readable and titled by the caller. */
export interface NewActivity extends KindFields {
  kind: ActivityKind;
  subject: string;
  body: string;
  ownerId: string;
  links: { contactIds: string[]; companyId?: string; dealId?: string; ticketId?: string };
  /** Seeds pin the id (seedId); otherwise a fresh one. */
  id?: Types.ObjectId;
}

const oid = (id: string | undefined) => (id ? new Types.ObjectId(id) : undefined);

/**
 * Inserts one activity and its timeline entry in `session` (no entry without the activity, no
 * activity without the entry). The entry's refs are the titled links, so it shows once on each
 * linked record's timeline and the timeline hooks keep their lastActivityAt current. Used by
 * logActivity, completeTask (follow-ups) and the seed.
 */
export async function insertActivity(
  timeline: TimelineWriter,
  data: NewActivity,
  links: readonly RecordRef[],
  session: ClientSession,
): Promise<ActivityRow> {
  const [doc] = await ActivityModel.create(
    [
      {
        _id: data.id ?? new Types.ObjectId(),
        kind: data.kind,
        subject: data.subject,
        body: data.body,
        occurredAt: data.occurredAt,
        durationMin: data.durationMin,
        direction: data.direction,
        callOutcome: data.callOutcome,
        dueOn: data.dueOn,
        assigneeId: oid(data.assigneeId),
        links: {
          contactIds: data.links.contactIds.map((id) => new Types.ObjectId(id)),
          companyId: oid(data.links.companyId),
          dealId: oid(data.links.dealId),
          ticketId: oid(data.links.ticketId),
        },
        ownerId: new Types.ObjectId(data.ownerId),
      },
    ],
    { session },
  );
  const row = doc!.toObject() as ActivityRow;
  await timeline.add(loggedEntry(entryOf(row), links), { session });
  return row;
}

/**
 * Marks an open task done at `at` with its TASK_COMPLETED entry, in `session`. Null when the task
 * is no longer open at `version` (completed or edited meanwhile). Used by completeTask and the seed.
 */
export async function markDone(
  timeline: TimelineWriter,
  task: { _id: unknown; version: number },
  links: readonly RecordRef[],
  at: Date,
  session: ClientSession,
): Promise<ActivityRow | null> {
  const doc = await ActivityModel.findOneAndUpdate(
    { _id: task._id, kind: 'TASK', version: task.version, doneAt: null },
    { $set: { doneAt: at }, $inc: { version: 1 } },
    { returnDocument: 'after', session },
  ).lean<ActivityRow>();
  if (!doc) return null;
  await timeline.add(completedEntry(entryOf(doc), links, at), { session });
  return doc;
}

/** "Follow up: <subject>", cut to the subject limit. */
export function followUpSubject(subject: string): string {
  const text = subject.startsWith('Follow up: ') ? subject : `Follow up: ${subject}`;
  return text.length > ACTIVITY_LIMITS.subject
    ? `${text.slice(0, ACTIVITY_LIMITS.subject - 1)}…`
    : text;
}

/** A stored activity's links in NewActivity form (follow-ups copy them). */
export function linksOf(links: LinkIds): NewActivity['links'] {
  const str = (v: unknown) => (v ? String(v) : undefined);
  return {
    contactIds: (links.contactIds ?? []).map(String),
    companyId: str(links.companyId),
    dealId: str(links.dealId),
    ticketId: str(links.ticketId),
  };
}
