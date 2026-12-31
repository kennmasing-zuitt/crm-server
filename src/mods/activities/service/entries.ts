import type { RecordRef, TimelineEntryInput } from '../../../core/ports.js';
import type { ActivityKind } from '../db/activity.model.js';

// Timeline entries written by activities (kinds and meta keys: src/mods/timeline/kinds.ts).
// Summaries are server-written: kind, direction, outcome, dates and field names, never typed text.

export const TITLE_MAX = 120;

/** A record title of at most 120 characters (subjects may be 160). */
export const titleOf = (subject: string) =>
  subject.length > TITLE_MAX ? `${subject.slice(0, TITLE_MAX - 1)}…` : subject;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2027-01-05' -> '5 Jan 2027'. */
export const dayLabel = (date: string) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

const OUTCOME: Record<string, string> = {
  CONNECTED: 'connected',
  NO_ANSWER: 'no answer',
  VOICEMAIL: 'voicemail',
  BUSY: 'busy',
};

const NOUN: Record<ActivityKind, string> = {
  EMAIL: 'Email',
  CALL: 'Call',
  MEETING: 'Meeting',
  NOTE: 'Note',
  TASK: 'Task',
};

const FIELD_LABEL: Record<string, string> = {
  subject: 'subject',
  body: 'notes',
  occurredAt: 'time',
  durationMin: 'duration',
  direction: 'direction',
  callOutcome: 'outcome',
  dueOn: 'due date',
  assigneeId: 'assignee',
};

export interface EntryActivity {
  id: string;
  kind: ActivityKind;
  subject: string;
  occurredAt: Date;
  direction?: string | null;
  callOutcome?: string | null;
  durationMin?: number | null;
  dueOn?: string | null;
  assigneeId?: string | null;
}

const subjectRef = (a: EntryActivity): RecordRef => ({
  type: 'ACTIVITY',
  id: a.id,
  title: titleOf(a.subject),
});

/** The "logged" entry of a new activity (or TASK_CREATED), at its occurredAt. */
export function loggedEntry(a: EntryActivity, links: readonly RecordRef[]): TimelineEntryInput {
  const base = { subject: subjectRef(a), refs: links };
  const minutes = a.durationMin ? `, ${a.durationMin} min` : '';
  switch (a.kind) {
    case 'EMAIL':
      return {
        ...base,
        kind: 'EMAIL_LOGGED',
        summary: a.direction === 'IN' ? 'Email received' : 'Email sent',
        meta: { direction: a.direction ?? 'OUT' },
        at: a.occurredAt,
      };
    case 'CALL':
      return {
        ...base,
        kind: 'CALL_LOGGED',
        summary: `${a.direction === 'IN' ? 'Inbound' : 'Outbound'} call, ${OUTCOME[a.callOutcome ?? ''] ?? 'logged'}${minutes}`,
        meta: { direction: a.direction ?? 'OUT', callOutcome: a.callOutcome ?? null },
        at: a.occurredAt,
      };
    case 'MEETING':
      return {
        ...base,
        kind: 'MEETING_LOGGED',
        summary: `Meeting${minutes}`,
        meta: {},
        at: a.occurredAt,
      };
    case 'NOTE':
      return { ...base, kind: 'NOTE_LOGGED', summary: 'Note added', meta: {}, at: a.occurredAt };
    case 'TASK':
      return {
        ...base,
        kind: 'TASK_CREATED',
        summary: `Task created, due ${dayLabel(a.dueOn ?? '')}`,
        meta: { dueOn: a.dueOn ?? null, assigneeId: a.assigneeId ?? null },
        at: a.occurredAt,
      };
  }
}

/** TASK_COMPLETED (a customer touch), at the completion instant. */
export function completedEntry(
  a: EntryActivity,
  links: readonly RecordRef[],
  at: Date,
): TimelineEntryInput {
  return {
    kind: 'TASK_COMPLETED',
    subject: subjectRef(a),
    refs: links,
    summary: 'Task completed',
    meta: {},
    at,
  };
}

/**
 * ACTIVITY_UPDATED with the changed field names. An open task carries its dueOn so the deals
 * hook can move the deal's next activity.
 */
export function updatedEntry(
  a: EntryActivity,
  links: readonly RecordRef[],
  fields: readonly string[],
  openTask: boolean,
): TimelineEntryInput {
  const labels = fields.map((f) => FIELD_LABEL[f] ?? f).join(', ');
  return {
    kind: 'ACTIVITY_UPDATED',
    subject: subjectRef(a),
    refs: links,
    summary: `${NOUN[a.kind]} updated: ${labels}`,
    meta: openTask ? { fields: [...fields], dueOn: a.dueOn ?? null } : { fields: [...fields] },
  };
}
