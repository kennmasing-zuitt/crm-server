/**
 * Timeline kinds that are a customer touch (TIMELINE_KIND_INFO[kind].activity === true). Contacts
 * and companies may not import the timeline module (boundaries), so the list is restated here and
 * tests/touch.test.ts proves it equals contract/timeline-kinds.json.
 */
export const CUSTOMER_TOUCH_KINDS: ReadonlySet<string> = new Set([
  'EMAIL_LOGGED',
  'CALL_LOGGED',
  'MEETING_LOGGED',
  'NOTE_LOGGED',
  'TASK_COMPLETED',
  'TICKET_REPLIED',
]);
