import { z } from 'zod';

import {
  expectedVersion,
  objectId,
  optionalObjectId,
  optionalText,
  text,
} from '../../../shared/validation/fields.js';
import { TICKET_LIMITS, TICKET_PRIORITIES, TICKET_STATUSES } from '../db/ticket.model.js';
import { MAX_POOL } from '../db/ticketRouting.model.js';

const SLA_STATES = ['ON_TRACK', 'AT_RISK', 'BREACHED', 'MET'] as const;
const nullable = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => v ?? undefined, schema.optional());

/** A body: trimmed, NFC, 1-5000; tabs and line breaks kept. */
const body = text(TICKET_LIMITS.description);

export const TicketsArgs = z.object({
  filter: z.preprocess(
    (v) => v ?? {},
    z.object({
      status: nullable(z.enum(TICKET_STATUSES)),
      mine: nullable(z.boolean()),
      slaState: nullable(z.enum(SLA_STATES)),
      contactId: optionalObjectId,
      companyId: optionalObjectId,
    }),
  ),
  cursor: nullable(z.string().max(200)),
  first: z.preprocess((v) => v ?? 20, z.number().int().min(1).max(50)),
});
export type TicketsInput = z.output<typeof TicketsArgs>;

export const IdArgs = z.object({ id: objectId });

export const OpenTicketArgs = z.object({
  input: z.object({
    subject: text(TICKET_LIMITS.subject),
    description: body,
    contactId: objectId,
    companyId: optionalObjectId,
    priority: z.preprocess((v) => v ?? 'NORMAL', z.enum(TICKET_PRIORITIES)),
  }),
});
export type OpenTicketInput = z.output<typeof OpenTicketArgs>['input'];

export const ReplyArgs = z.object({ id: objectId, body, public: z.boolean() });
export type ReplyInput = z.output<typeof ReplyArgs>;

export const StatusArgs = z.object({
  id: objectId,
  status: z.enum(TICKET_STATUSES),
  expectedVersion,
});
export type StatusInput = z.output<typeof StatusArgs>;

export const CloseArgs = z.object({ id: objectId, expectedVersion });

export const AssignArgs = z.object({ id: objectId, assigneeId: objectId });

export const PoolArgs = z.object({
  agentIds: z
    .array(objectId)
    .max(MAX_POOL)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'List each agent once.' }),
});

/** 43 base64url characters = 32 random bytes. Anything else is an unknown token. */
export const CSAT_TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const TokenArgs = z.object({ token: z.string().max(200) });

export const SubmitCsatArgs = z.object({
  token: z.string().max(200),
  score: z.number().int().min(1).max(5),
  comment: optionalText(TICKET_LIMITS.csatComment),
});
export type SubmitCsatInput = z.output<typeof SubmitCsatArgs>;
