/**
 * Every timeline entry kind (timeline_entries.kind). Frozen at slice 0: writers add none.
 * Exported to contract/timeline-kinds.json by `npm run gen`. This file imports nothing so that
 * core, compose, modules and scripts can all read it.
 *
 * subject: the RecordType of the entry's subject {type,id}.
 * activity: a customer touch. Timeline hooks (src/compose/timelineHooks.ts) move lastActivityAt
 *   on the linked records for these kinds only; the 7-day stale flag reads it. Scheduling a task
 *   or a follow-up is not a touch.
 * meta: keys the writer must put in entry.meta (flat ids, enum values, field names, dates; never
 *   a body). `fields` = names of the changed fields. TASK_CREATED and ACTIVITY_UPDATED of a task
 *   carry `dueOn` (YYYY-MM-DD): the deals hook keeps Deal.openTasks (nextActivity) from them.
 */
export const TIMELINE_KIND_INFO = {
  // contacts
  CONTACT_CREATED: { subject: 'CONTACT', activity: false, meta: [] },
  CONTACT_UPDATED: { subject: 'CONTACT', activity: false, meta: ['fields'] },
  CONTACT_COMPANY_CHANGED: { subject: 'CONTACT', activity: false, meta: ['companyId'] },
  CONTACT_ARCHIVED: { subject: 'CONTACT', activity: false, meta: [] },
  // companies
  COMPANY_CREATED: { subject: 'COMPANY', activity: false, meta: [] },
  COMPANY_UPDATED: { subject: 'COMPANY', activity: false, meta: ['fields'] },
  COMPANY_ARCHIVED: { subject: 'COMPANY', activity: false, meta: [] },
  // deals
  DEAL_CREATED: { subject: 'DEAL', activity: false, meta: ['stage'] },
  DEAL_UPDATED: { subject: 'DEAL', activity: false, meta: ['fields'] },
  DEAL_STAGE_CHANGED: { subject: 'DEAL', activity: false, meta: ['from', 'to'] },
  DEAL_WON: { subject: 'DEAL', activity: false, meta: ['from'] },
  DEAL_LOST: { subject: 'DEAL', activity: false, meta: ['from', 'lostReason'] },
  DEAL_REASSIGNED: { subject: 'DEAL', activity: false, meta: ['fromOwnerId', 'toOwnerId'] },
  DEAL_FOLLOW_UP_SET: { subject: 'DEAL', activity: false, meta: ['followUpOn'] },
  DEAL_FOLLOW_UP_CLEARED: { subject: 'DEAL', activity: false, meta: [] },
  // activities (one "logged" kind per activity kind)
  EMAIL_LOGGED: { subject: 'ACTIVITY', activity: true, meta: ['direction'] },
  CALL_LOGGED: { subject: 'ACTIVITY', activity: true, meta: ['direction', 'callOutcome'] },
  MEETING_LOGGED: { subject: 'ACTIVITY', activity: true, meta: [] },
  NOTE_LOGGED: { subject: 'ACTIVITY', activity: true, meta: [] },
  TASK_CREATED: { subject: 'ACTIVITY', activity: false, meta: ['dueOn', 'assigneeId'] },
  TASK_COMPLETED: { subject: 'ACTIVITY', activity: true, meta: [] },
  ACTIVITY_UPDATED: { subject: 'ACTIVITY', activity: false, meta: ['fields'] },
  // tickets
  TICKET_OPENED: { subject: 'TICKET', activity: false, meta: ['ref', 'priority'] },
  TICKET_REPLIED: { subject: 'TICKET', activity: true, meta: ['ref'] },
  TICKET_NOTE_ADDED: { subject: 'TICKET', activity: false, meta: ['ref'] },
  TICKET_ASSIGNED: { subject: 'TICKET', activity: false, meta: ['ref', 'assigneeId'] },
  TICKET_STATUS_CHANGED: { subject: 'TICKET', activity: false, meta: ['ref', 'from', 'to'] },
  TICKET_CLOSED: { subject: 'TICKET', activity: false, meta: ['ref'] },
  TICKET_CSAT_RECEIVED: { subject: 'TICKET', activity: false, meta: ['ref', 'score'] },
  // campaigns: one entry per recipient, refs = contact + campaign
  CAMPAIGN_SENT: { subject: 'CAMPAIGN', activity: false, meta: [] },
  // segments (DECISIONS 16: SEGMENT is a RecordType, read through segmentsPort under segments:read)
  SEGMENT_CREATED: { subject: 'SEGMENT', activity: false, meta: [] },
} as const satisfies Record<
  string,
  { subject: string; activity: boolean; meta: readonly string[] }
>;

export type TimelineKind = keyof typeof TIMELINE_KIND_INFO;

export const TIMELINE_KINDS = Object.keys(TIMELINE_KIND_INFO) as TimelineKind[];

/** Kinds that count as a customer touch (move lastActivityAt). */
export const ACTIVITY_KINDS: readonly TimelineKind[] = TIMELINE_KINDS.filter(
  (kind) => TIMELINE_KIND_INFO[kind].activity,
);

export const isTimelineKind = (value: string): value is TimelineKind =>
  Object.hasOwn(TIMELINE_KIND_INFO, value);
