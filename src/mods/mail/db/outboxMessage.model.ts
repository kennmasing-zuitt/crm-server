import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { ObjectId, valueOptions } from '../../../core/db/schema.js';

/** Every update and delete through the model throws; only inserts are allowed (as audit_events). */
function appendOnly(schema: Schema, collection: string): void {
  const refuse = () => {
    throw new Error(`${collection} is append-only.`);
  };
  schema.pre(
    [
      'updateOne',
      'updateMany',
      'findOneAndUpdate',
      'replaceOne',
      'findOneAndReplace',
      'deleteOne',
      'deleteMany',
      'findOneAndDelete',
    ],
    refuse,
  );
  schema.pre('deleteOne', { document: true, query: false }, refuse);
  schema.pre('updateOne', { document: true, query: false }, refuse);
  schema.pre('save', function () {
    if (!this.isNew) refuse();
  });
}

export const OUTBOX_SOURCE_KINDS = ['CAMPAIGN', 'CSAT'] as const;
/** The stub adapter never sends: every message stays HELD. */
export const OUTBOX_STATUSES = ['HELD'] as const;
export const OUTBOX_LIMITS = { to: 254, subject: 160, bodyText: 10000 } as const;

const sourceSchema = new Schema(
  {
    kind: { type: String, enum: OUTBOX_SOURCE_KINDS, required: true },
    /** Campaign id, or ticket id for a CSAT request. */
    id: { type: ObjectId, required: true },
  },
  valueOptions,
);

export const outboxMessageSchema = new Schema(
  {
    to: { type: String, required: true, lowercase: true, trim: true, maxlength: OUTBOX_LIMITS.to },
    toContactId: ObjectId,
    subject: { type: String, required: true, maxlength: OUTBOX_LIMITS.subject },
    bodyText: { type: String, required: true, maxlength: OUTBOX_LIMITS.bodyText },
    source: { type: sourceSchema, required: true },
    status: { type: String, enum: OUTBOX_STATUSES, required: true, default: 'HELD' },
  },
  {
    strict: 'throw',
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'outbox_messages',
  },
);

outboxMessageSchema.index({ createdAt: -1 });
outboxMessageSchema.index({ 'source.kind': 1, 'source.id': 1 });

appendOnly(outboxMessageSchema, 'outbox_messages');

export type OutboxMessage = InferSchemaType<typeof outboxMessageSchema>;
export type OutboxMessageDoc = HydratedDocument<OutboxMessage>;
export const OutboxMessageModel = model('OutboxMessage', outboxMessageSchema);
