import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { ObjectId } from '../../../core/db/schema.js';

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

export const TICKET_MESSAGE_LIMITS = { body: 5000, authorName: 120 } as const;

export const ticketMessageSchema = new Schema(
  {
    ticketId: { type: ObjectId, required: true },
    authorId: { type: ObjectId, required: true },
    /** Snapshot: stays true after a rename. */
    authorName: { type: String, required: true, maxlength: TICKET_MESSAGE_LIMITS.authorName },
    body: { type: String, required: true, minlength: 1, maxlength: TICKET_MESSAGE_LIMITS.body },
    /** true = reply to the customer (counts for first response); false = internal note. */
    public: { type: Boolean, required: true },
    at: { type: Date, required: true },
  },
  { strict: 'throw', collection: 'ticket_messages' },
);

ticketMessageSchema.index({ ticketId: 1, at: 1 });

appendOnly(ticketMessageSchema, 'ticket_messages');

export type TicketMessage = InferSchemaType<typeof ticketMessageSchema>;
export type TicketMessageDoc = HydratedDocument<TicketMessage>;
export const TicketMessageModel = model('TicketMessage', ticketMessageSchema);
