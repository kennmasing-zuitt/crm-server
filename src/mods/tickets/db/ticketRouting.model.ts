import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { ObjectId } from '../../../core/db/schema.js';

export const MAX_POOL = 50;
export const ROUTING_ID = 'default';

/**
 * The round-robin pool, one document `_id: 'default'`. Assignment is
 * findOneAndUpdate({_id:'default'}, {$inc:{cursor:1}}) then agentIds[(cursor-1) % n], skipping
 * disabled agents (at most n tries).
 */
export const ticketRoutingSchema = new Schema(
  {
    _id: { type: String, required: true, enum: [ROUTING_ID] },
    agentIds: {
      type: [ObjectId],
      default: [],
      validate: {
        validator: (list: unknown[]) =>
          list.length <= MAX_POOL && new Set(list.map(String)).size === list.length,
        message: `At most ${MAX_POOL} distinct agents.`,
      },
    },
    cursor: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true, strict: 'throw', collection: 'ticket_routing' },
);

export type TicketRouting = InferSchemaType<typeof ticketRoutingSchema>;
export type TicketRoutingDoc = HydratedDocument<TicketRouting>;
export const TicketRoutingModel = model('TicketRouting', ticketRoutingSchema);
