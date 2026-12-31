import { type InferSchemaType, model, Schema } from 'mongoose';

import { ObjectId, valueOptions } from '../../../core/db/schema.js';
import { RECORD_TYPES } from '../../../core/ports.js';
import { TIMELINE_KINDS } from '../kinds.js';

export const TIMELINE_LIMITS = {
  actorName: 120,
  title: 120,
  summary: 200,
  refsMin: 1,
  refsMax: 15,
  metaBytes: 1024,
} as const;

const refSchema = new Schema(
  {
    type: { type: String, enum: RECORD_TYPES, required: true },
    id: { type: ObjectId, required: true },
    /** Snapshot: stays as written after a rename. */
    title: { type: String, required: true, maxlength: TIMELINE_LIMITS.title },
  },
  valueOptions,
);

const subjectSchema = new Schema(
  {
    type: { type: String, enum: RECORD_TYPES, required: true },
    id: { type: ObjectId, required: true },
  },
  valueOptions,
);

/** One document per action; it shows on the timeline of every record in `refs` (plan C section 2). */
export const timelineEntrySchema = new Schema(
  {
    at: { type: Date, required: true },
    kind: { type: String, enum: TIMELINE_KINDS, required: true },
    /** Null only for the system actor of a public action (CUSTOMER_ACTOR, core/ports.ts). */
    actorId: { type: ObjectId, default: null },
    actorName: { type: String, required: true, maxlength: TIMELINE_LIMITS.actorName },
    subject: { type: subjectSchema, required: true },
    refs: {
      type: [refSchema],
      validate: {
        validator: (list: unknown[]) =>
          list.length >= TIMELINE_LIMITS.refsMin && list.length <= TIMELINE_LIMITS.refsMax,
        message: `A timeline entry links ${TIMELINE_LIMITS.refsMin}-${TIMELINE_LIMITS.refsMax} records.`,
      },
    },
    /** Written by the server from the action; never user-typed body text. */
    summary: { type: String, required: true, maxlength: TIMELINE_LIMITS.summary },
    /** Ids, field names and enum values only. */
    meta: {
      type: Schema.Types.Mixed,
      default: () => ({}),
      validate: {
        validator: (meta: unknown) =>
          Buffer.byteLength(JSON.stringify(meta ?? {}), 'utf8') <= TIMELINE_LIMITS.metaBytes,
        message: `meta is limited to ${TIMELINE_LIMITS.metaBytes} bytes.`,
      },
    },
  },
  { strict: 'throw', collection: 'timeline_entries', minimize: false },
);

timelineEntrySchema.index({ 'refs.type': 1, 'refs.id': 1, at: -1, _id: -1 });
timelineEntrySchema.index({ at: -1 });

// Append-only, as audit_events: every update and delete through the model throws.
const refuse = () => {
  throw new Error('timeline_entries is append-only.');
};
timelineEntrySchema.pre(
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
timelineEntrySchema.pre('deleteOne', { document: true, query: false }, refuse);
timelineEntrySchema.pre('updateOne', { document: true, query: false }, refuse);
timelineEntrySchema.pre('save', function () {
  if (!this.isNew) refuse();
});

export type TimelineEntryDoc = InferSchemaType<typeof timelineEntrySchema> & { _id: unknown };
export const TimelineEntryModel = model('TimelineEntry', timelineEntrySchema);
