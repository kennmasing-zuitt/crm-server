import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { baseOptions, DATE_ONLY, ObjectId, valueOptions } from '../../../core/db/schema.js';

export const ACTIVITY_KINDS = ['EMAIL', 'CALL', 'MEETING', 'NOTE', 'TASK'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export const DIRECTIONS = ['IN', 'OUT'] as const;
export const CALL_OUTCOMES = ['CONNECTED', 'NO_ANSWER', 'VOICEMAIL', 'BUSY'] as const;
export const ACTIVITY_LIMITS = {
  subject: 160,
  body: 5000,
  durationMin: 1440,
  contacts: 10,
} as const;

const linksSchema = new Schema(
  {
    contactIds: {
      type: [ObjectId],
      default: [],
      validate: {
        validator: (list: unknown[]) => list.length <= ACTIVITY_LIMITS.contacts,
        message: `At most ${ACTIVITY_LIMITS.contacts} contacts.`,
      },
    },
    companyId: ObjectId,
    dealId: ObjectId,
    ticketId: ObjectId,
  },
  valueOptions,
);

export const activitySchema = new Schema(
  {
    kind: { type: String, enum: ACTIVITY_KINDS, required: true, immutable: true },
    subject: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: ACTIVITY_LIMITS.subject,
    },
    /** Plain text. Never copied into a timeline entry (summary is server-written). */
    body: { type: String, default: '', maxlength: ACTIVITY_LIMITS.body },
    /** When it happened (EMAIL/CALL/MEETING/NOTE); creation instant for a TASK. */
    occurredAt: { type: Date, required: true },
    durationMin: { type: Number, min: 0, max: ACTIVITY_LIMITS.durationMin },
    /** EMAIL and CALL only. */
    direction: { type: String, enum: DIRECTIONS },
    /** CALL only. */
    callOutcome: { type: String, enum: CALL_OUTCOMES },
    /** TASK only: Manila calendar date. */
    dueOn: { type: String, match: DATE_ONLY },
    /** TASK only: set by completeTask. */
    doneAt: Date,
    /** TASK only: the person who must do it (scope O for tasks). */
    assigneeId: ObjectId,
    /** At least one link (LINK_REQUIRED). */
    links: { type: linksSchema, required: true, default: () => ({}) },
    /** Who logged it (scope O/T). */
    ownerId: { type: ObjectId, required: true },
    version: { type: Number, required: true, default: 1 },
  },
  { ...baseOptions, collection: 'activities' },
);

activitySchema.index({ 'links.contactIds': 1, occurredAt: -1 });
activitySchema.index({ 'links.dealId': 1 });
activitySchema.index({ 'links.companyId': 1 });
activitySchema.index({ 'links.ticketId': 1 });
activitySchema.index({ assigneeId: 1, doneAt: 1, dueOn: 1 });

const KIND_FIELDS: Record<string, readonly ActivityKind[]> = {
  direction: ['EMAIL', 'CALL'],
  callOutcome: ['CALL'],
  dueOn: ['TASK'],
  doneAt: ['TASK'],
  assigneeId: ['TASK'],
};

// Save path: kind-specific fields only on their kind; a task has a due date and an assignee;
// at least one link. The service applies the same rules to update operators.
activitySchema.pre('validate', function kindRules() {
  for (const [field, kinds] of Object.entries(KIND_FIELDS)) {
    if (this.get(field) != null && !kinds.includes(this.kind as ActivityKind)) {
      this.invalidate(field, `${field} is only kept for ${kinds.join('/')}.`);
    }
  }
  if (this.kind === 'TASK' && (!this.dueOn || !this.assigneeId)) {
    this.invalidate('dueOn', 'A task needs dueOn and assigneeId.');
  }
  const links = this.links;
  const linked =
    (links?.contactIds?.length ?? 0) > 0 || links?.companyId || links?.dealId || links?.ticketId;
  if (!linked) this.invalidate('links', 'At least one linked record is required.');
});

export type Activity = InferSchemaType<typeof activitySchema>;
export type ActivityDoc = HydratedDocument<Activity>;
export const ActivityModel = model('Activity', activitySchema);
