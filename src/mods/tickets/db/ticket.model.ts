import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { baseOptions, ObjectId, valueOptions } from '../../../core/db/schema.js';
import { lockFields } from '../../../shared/db/immutable.js';

export const TICKET_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export const TICKET_STATUSES = ['NEW', 'OPEN', 'PENDING', 'RESOLVED', 'CLOSED'] as const;
/** First-response SLA in business minutes (DECISIONS row 11: 4 business hours). */
export const FIRST_RESPONSE_MINUTES = 240;
/** AT_RISK below this many business minutes left. */
export const AT_RISK_MINUTES = 60;
export const CSAT_TTL_DAYS = 14;
export const TICKET_LIMITS = { subject: 160, description: 5000, csatComment: 500 } as const;
/** TCK-YY-NNNNNNN-C (shared refs, kind TCK, Luhn check digit). */
export const TICKET_REF = /^TCK-\d{2}-\d{7}-\d$/;

const csatSchema = new Schema(
  {
    score: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, maxlength: TICKET_LIMITS.csatComment },
    at: { type: Date, required: true },
  },
  valueOptions,
);

export const ticketSchema = new Schema(
  {
    ref: { type: String, required: true, immutable: true, match: TICKET_REF },
    subject: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: TICKET_LIMITS.subject,
    },
    description: {
      type: String,
      required: true,
      minlength: 1,
      maxlength: TICKET_LIMITS.description,
    },
    contactId: { type: ObjectId, required: true },
    companyId: ObjectId,
    priority: { type: String, enum: TICKET_PRIORITIES, required: true, default: 'NORMAL' },
    status: { type: String, enum: TICKET_STATUSES, required: true, default: 'NEW' },
    /** Round robin sets it; absent = unassigned (empty pool or every agent disabled). */
    assigneeId: ObjectId,
    /** addBusinessMinutes(createdAt, FIRST_RESPONSE_MINUTES), Manila business hours minus holidays. */
    firstResponseDueAt: { type: Date, required: true },
    /** The first public reply. */
    firstRespondedAt: Date,
    closedAt: Date,
    csat: csatSchema,
    /** SHA-256 hex of the one-time CSAT token; the token itself is never stored. */
    csatTokenHash: { type: String, select: false, match: /^[0-9a-f]{64}$/ },
    csatExpiresAt: Date,
    /** Lowercased subject words and the ref; maintained by the service (prefix search). */
    searchTokens: { type: [String], default: [] },
    lastActivityAt: Date,
    version: { type: Number, required: true, default: 1 },
  },
  { ...baseOptions, collection: 'tickets' },
);

ticketSchema.index({ ref: 1 }, { unique: true });
ticketSchema.index({ assigneeId: 1, status: 1 });
ticketSchema.index({ status: 1, firstResponseDueAt: 1 });
ticketSchema.index({ contactId: 1 });
ticketSchema.index({ companyId: 1 });
ticketSchema.index({ searchTokens: 1 });
ticketSchema.index(
  { csatTokenHash: 1 },
  { unique: true, partialFilterExpression: { csatTokenHash: { $type: 'string' } } },
);

// The reference is fixed at creation, for save() and for update operations alike.
lockFields(ticketSchema, ['ref']);

export type Ticket = InferSchemaType<typeof ticketSchema>;
export type TicketDoc = HydratedDocument<Ticket>;
export const TicketModel = model('Ticket', ticketSchema);
