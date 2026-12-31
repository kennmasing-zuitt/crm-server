import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { baseOptions, DATE_ONLY, ObjectId, valueOptions } from '../../../core/db/schema.js';

export const DEAL_STAGES = ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const;
export type DealStage = (typeof DEAL_STAGES)[number];
/** Win probability per stage, percent (DECISIONS row 11). */
export const STAGE_PROBABILITY: Record<DealStage, number> = {
  LEAD: 10,
  QUALIFIED: 25,
  PROPOSAL: 50,
  NEGOTIATION: 75,
  WON: 100,
  LOST: 0,
};
export const OPEN_STAGES = ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION'] as const;
/** Fixed list of 6 (SYNTHESIS 16); required when the stage is LOST. */
export const LOST_REASONS = [
  'PRICE',
  'COMPETITOR',
  'NO_BUDGET',
  'NO_DECISION',
  'TIMING',
  'OTHER',
] as const;
/** Centavos: integer, 0..10^13 (PHP 100 billion). */
export const MAX_CENTAVOS = 10_000_000_000_000;
export const STALE_DAYS = 7;
export const DEAL_LIMITS = {
  title: 120,
  contacts: 10,
  lostNote: 200,
  followUpNote: 200,
  openTasks: 100,
} as const;

/** An open TASK linked to the deal (deals cannot import activities: kept by timeline hooks). */
const openTaskSchema = new Schema(
  {
    taskId: { type: ObjectId, required: true },
    dueOn: { type: String, required: true, match: DATE_ONLY },
  },
  valueOptions,
);

export const dealSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, minlength: 1, maxlength: DEAL_LIMITS.title },
    amount: {
      type: Number,
      required: true,
      min: 0,
      max: MAX_CENTAVOS,
      validate: { validator: Number.isInteger, message: 'amount is whole centavos.' },
    },
    stage: { type: String, enum: DEAL_STAGES, required: true, default: 'LEAD' },
    companyId: { type: ObjectId, required: true },
    contactIds: {
      type: [ObjectId],
      default: [],
      validate: {
        validator: (list: unknown[]) => list.length <= DEAL_LIMITS.contacts,
        message: `At most ${DEAL_LIMITS.contacts} contacts.`,
      },
    },
    /** Scope O/T reads this field. */
    ownerId: { type: ObjectId, required: true },
    /** Manila calendar date 'YYYY-MM-DD'; the forecast period test reads it. */
    expectedCloseOn: { type: String, match: DATE_ONLY },
    /** Set when the deal moves to WON or LOST; cleared when it reopens. */
    closedAt: Date,
    lostReason: { type: String, enum: LOST_REASONS },
    lostNote: { type: String, trim: true, maxlength: DEAL_LIMITS.lostNote },
    /** Manila calendar date; due when <= today (Manila). */
    followUpOn: { type: String, match: DATE_ONLY },
    followUpNote: { type: String, trim: true, maxlength: DEAL_LIMITS.followUpNote },
    /**
     * Open tasks linked to this deal, kept by dealsPort.onTimeline: TASK_CREATED adds
     * {subject.id, meta.dueOn}, ACTIVITY_UPDATED with meta.dueOn moves it, TASK_COMPLETED removes
     * it. nextActivity = the earliest of these dueOn dates and followUpOn.
     */
    openTasks: {
      type: [openTaskSchema],
      default: [],
      validate: {
        validator: (list: unknown[]) => list.length <= DEAL_LIMITS.openTasks,
        message: `At most ${DEAL_LIMITS.openTasks} open tasks are tracked.`,
      },
    },
    /** Defaults to the creation instant; moved by timeline hooks on activity kinds. */
    lastActivityAt: { type: Date, required: true, default: () => new Date() },
    stageChangedAt: { type: Date, required: true, default: () => new Date() },
    /** Board order inside a stage column (ascending). */
    position: { type: Number, required: true, default: 0 },
    /** Lowercased title words; maintained by the service (prefix search). */
    searchTokens: { type: [String], default: [] },
    version: { type: Number, required: true, default: 1 },
  },
  { ...baseOptions, collection: 'deals' },
);

dealSchema.index({ stage: 1, ownerId: 1, position: 1 });
dealSchema.index({ ownerId: 1, stage: 1, lastActivityAt: 1 });
dealSchema.index({ expectedCloseOn: 1, stage: 1 });
dealSchema.index({ companyId: 1 });
dealSchema.index({ contactIds: 1 });
dealSchema.index({ searchTokens: 1 });
// pipeline.closed: WON/LOST closed this quarter, most recent first.
dealSchema.index({ stage: 1, closedAt: -1, _id: -1 });

// Save path: a LOST deal carries a reason; any other stage carries none. Update operators are
// checked by the service (moveDeal), which also clears the reason on reopen.
dealSchema.pre('validate', function lostReasonRule() {
  if (this.stage === 'LOST' && !this.lostReason) {
    this.invalidate('lostReason', 'lostReason is required when the stage is LOST.');
  }
  if (this.stage !== 'LOST' && (this.lostReason || this.lostNote)) {
    this.invalidate('lostReason', 'lostReason is only kept for a LOST deal.');
  }
});

export type Deal = InferSchemaType<typeof dealSchema>;
export type DealDoc = HydratedDocument<Deal>;
export const DealModel = model('Deal', dealSchema);
