import mongoose, { Types } from 'mongoose';

import type { PortCaller, RecordRef, RecordType, TimelineEntry } from '../../../core/module.js';
import type { RecordProvider, TimelineHook } from '../../../core/providers.js';
import { ownerInScope } from '../../../shared/authz/scope.js';
import { activitiesPort } from '../index.js';

// Test-only stand-ins for the contacts, companies, deals and tickets ports (stubs on this branch):
// each record has an owner, and canRead/describe apply the owning module's read key and scope
// exactly as the real ports document it (ownerInScope over the caller's scope).

const READ_KEY: Record<string, string> = {
  CONTACT: 'contacts:read',
  COMPANY: 'companies:read',
  DEAL: 'deals:read',
  TICKET: 'tickets:read',
};

export interface FakeRecord {
  type: RecordType;
  id: string;
  title: string;
  ownerId: string;
}

export function fakeRecords() {
  const store = new Map<string, FakeRecord>();
  let n = 0;
  const provider = (type: RecordType): RecordProvider => {
    const readable = async (ctx: PortCaller, id: string) => {
      const rec = store.get(`${type}:${id}`);
      return Boolean(rec && (await ownerInScope(ctx, READ_KEY[type]!, rec.ownerId)));
    };
    return {
      canRead: readable,
      describe: async (ctx, ids) => {
        const out: Array<{ id: string; title: string }> = [];
        for (const id of ids) {
          if (await readable(ctx, id)) out.push({ id, title: store.get(`${type}:${id}`)!.title });
        }
        return out;
      },
    };
  };
  return {
    providers: {
      CONTACT: provider('CONTACT'),
      COMPANY: provider('COMPANY'),
      DEAL: provider('DEAL'),
      TICKET: provider('TICKET'),
      ACTIVITY: activitiesPort,
    },
    /** A record of `type` owned by `ownerId`, with a distinct title. */
    add(
      type: 'CONTACT' | 'COMPANY' | 'DEAL' | 'TICKET',
      ownerId: string,
      title?: string,
    ): RecordRef {
      n += 1;
      const rec = {
        type,
        id: new Types.ObjectId().toHexString(),
        title: title ?? `${type.toLowerCase()} ${n}`,
        ownerId,
      };
      store.set(`${type}:${rec.id}`, rec);
      return { type, id: rec.id, title: rec.title };
    },
  };
}

/** A timeline hook that records every entry it sees (proves hooks ran inside the write). */
export function recordingHook() {
  const seen: TimelineEntry[] = [];
  const hook: TimelineHook = async (entry) => {
    seen.push(entry);
  };
  return { hook, seen };
}

/** Stored timeline entries whose subject is the activity, oldest first. */
export const entriesOf = (activityId: string) =>
  mongoose.connection
    .collection('timeline_entries')
    .find({ 'subject.type': 'ACTIVITY', 'subject.id': new Types.ObjectId(activityId) })
    .sort({ at: 1, _id: 1 })
    .toArray();

export const TIMELINE = `query($ref: RecordRefInput!) {
  timeline(ref: $ref) { items { kind summary at subject { id } refs { type id title } } } }`;

export const ACTIVITY_FIELDS = `id kind subject body occurredAt durationMin direction callOutcome
  dueOn doneAt version assignee { id name } owner { id name }
  links { contacts { id title } company { id title } deal { id title } ticket { id title } }`;

export const LOG = `mutation($input: LogActivityInput!) { logActivity(input: $input) { ${ACTIVITY_FIELDS} } }`;
export const UPDATE = `mutation($id: ID!, $v: Int!, $input: UpdateActivityInput!) {
  updateActivity(id: $id, expectedVersion: $v, input: $input) { ${ACTIVITY_FIELDS} } }`;
export const COMPLETE = `mutation($id: ID!, $v: Int!, $f: Date) {
  completeTask(id: $id, expectedVersion: $v, followUpOn: $f) { ${ACTIVITY_FIELDS} } }`;
export const LIST = `query($ref: RecordRefInput!, $kinds: [ActivityKind!], $cursor: String, $first: Int) {
  activities(ref: $ref, kinds: $kinds, cursor: $cursor, first: $first) {
    items { ${ACTIVITY_FIELDS} } nextCursor } }`;
export const MY_TASKS = `query($open: Boolean, $cursor: String, $first: Int) {
  myTasks(open: $open, cursor: $cursor, first: $first) { items { id subject dueOn doneAt } nextCursor } }`;

/** GraphQL Activity as these documents select it. */
export interface ActivityOut {
  id: string;
  kind: string;
  subject: string;
  body: string;
  occurredAt: string;
  durationMin: number | null;
  direction: string | null;
  callOutcome: string | null;
  dueOn: string | null;
  doneAt: string | null;
  version: number;
  assignee: { id: string; name: string } | null;
  owner: { id: string; name: string };
  links: {
    contacts: { id: string; title: string }[];
    company: { id: string; title: string } | null;
    deal: { id: string; title: string } | null;
    ticket: { id: string; title: string } | null;
  };
}
