/**
 * Every timeline entry kind (timeline_entries.kind). Frozen at slice 0: writers add none.
 * Exported to contract/timeline-kinds.json by `npm run gen`. This file imports nothing so that
 * core, compose, modules and scripts can all read it.
 *
 * `subject` is the RecordType of the entry's subject {type,id}. `activity: true` marks a customer
 * touch: it moves lastActivityAt on every linked deal, contact, company and ticket (timeline hooks),
 * which is what the 7-day stale flag reads. Scheduling a task or a follow-up is not a touch.
 */
export const TIMELINE_KIND_INFO = {
  // contacts
  CONTACT_CREATED: { subject: 'CONTACT', activity: false },
  CONTACT_UPDATED: { subject: 'CONTACT', activity: false },
  CONTACT_COMPANY_CHANGED: { subject: 'CONTACT', activity: false },
  CONTACT_ARCHIVED: { subject: 'CONTACT', activity: false },
  // companies
  COMPANY_CREATED: { subject: 'COMPANY', activity: false },
  COMPANY_UPDATED: { subject: 'COMPANY', activity: false },
  COMPANY_ARCHIVED: { subject: 'COMPANY', activity: false },
  // deals
  DEAL_CREATED: { subject: 'DEAL', activity: false },
  DEAL_UPDATED: { subject: 'DEAL', activity: false },
  DEAL_STAGE_CHANGED: { subject: 'DEAL', activity: false },
  DEAL_WON: { subject: 'DEAL', activity: false },
  DEAL_LOST: { subject: 'DEAL', activity: false },
  DEAL_REASSIGNED: { subject: 'DEAL', activity: false },
  DEAL_FOLLOW_UP_SET: { subject: 'DEAL', activity: false },
  DEAL_FOLLOW_UP_CLEARED: { subject: 'DEAL', activity: false },
  // activities (one "logged" kind per activity kind)
  EMAIL_LOGGED: { subject: 'ACTIVITY', activity: true },
  CALL_LOGGED: { subject: 'ACTIVITY', activity: true },
  MEETING_LOGGED: { subject: 'ACTIVITY', activity: true },
  NOTE_LOGGED: { subject: 'ACTIVITY', activity: true },
  TASK_CREATED: { subject: 'ACTIVITY', activity: false },
  TASK_COMPLETED: { subject: 'ACTIVITY', activity: true },
  ACTIVITY_UPDATED: { subject: 'ACTIVITY', activity: false },
  // tickets
  TICKET_OPENED: { subject: 'TICKET', activity: false },
  TICKET_REPLIED: { subject: 'TICKET', activity: true },
  TICKET_NOTE_ADDED: { subject: 'TICKET', activity: false },
  TICKET_ASSIGNED: { subject: 'TICKET', activity: false },
  TICKET_STATUS_CHANGED: { subject: 'TICKET', activity: false },
  TICKET_CLOSED: { subject: 'TICKET', activity: false },
  TICKET_CSAT_RECEIVED: { subject: 'TICKET', activity: false },
  // campaigns: one entry per recipient, refs = contact + campaign
  CAMPAIGN_SENT: { subject: 'CAMPAIGN', activity: false },
  // segments: RecordType has no SEGMENT yet (see reports/s0-contract.md, Requests for Staff)
  SEGMENT_CREATED: { subject: 'SEGMENT', activity: false },
} as const satisfies Record<string, { subject: string; activity: boolean }>;

export type TimelineKind = keyof typeof TIMELINE_KIND_INFO;

export const TIMELINE_KINDS = Object.keys(TIMELINE_KIND_INFO) as TimelineKind[];

/** Kinds that count as a customer touch (move lastActivityAt). */
export const ACTIVITY_KINDS: readonly TimelineKind[] = TIMELINE_KINDS.filter(
  (kind) => TIMELINE_KIND_INFO[kind].activity,
);

export const isTimelineKind = (value: string): value is TimelineKind =>
  Object.hasOwn(TIMELINE_KIND_INFO, value);
