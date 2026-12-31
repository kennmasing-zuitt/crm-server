import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { baseOptions, ObjectId } from '../../../core/db/schema.js';

/** DRAFT is editable; QUEUED = sent to the outbox (the stub never delivers), final. */
export const CAMPAIGN_STATUSES = ['DRAFT', 'QUEUED'] as const;
/** DECISIONS row 13. */
export const MAX_RECIPIENTS = 5000;
export const CAMPAIGN_LIMITS = { name: 80, subject: 160, bodyText: 10000 } as const;

export const campaignSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: CAMPAIGN_LIMITS.name,
    },
    segmentId: { type: ObjectId, required: true },
    subject: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: CAMPAIGN_LIMITS.subject,
    },
    bodyText: { type: String, required: true, minlength: 1, maxlength: CAMPAIGN_LIMITS.bodyText },
    status: { type: String, enum: CAMPAIGN_STATUSES, required: true, default: 'DRAFT' },
    /** Snapshot at send: contacts in the segment that have an email, at most MAX_RECIPIENTS. */
    recipientCount: { type: Number, min: 0, max: MAX_RECIPIENTS },
    queuedAt: Date,
    version: { type: Number, required: true, default: 1 },
  },
  { ...baseOptions, collection: 'campaigns' },
);

campaignSchema.index({ status: 1, updatedAt: -1 });
campaignSchema.index({ segmentId: 1 });

export type Campaign = InferSchemaType<typeof campaignSchema>;
export type CampaignDoc = HydratedDocument<Campaign>;
export const CampaignModel = model('Campaign', campaignSchema);
