import { type InferSchemaType, model, Schema } from 'mongoose';

/** One counter per kind and full Manila year, as in Linea; _id provides the unique index. */
export const refCounterSchema = new Schema(
  { _id: { type: String, required: true }, seq: { type: Number, required: true, default: 0 } },
  { strict: 'throw', collection: 'counters', versionKey: false },
);

export type RefCounter = InferSchemaType<typeof refCounterSchema>;
export const RefCounterModel = model('RefCounter', refCounterSchema);
