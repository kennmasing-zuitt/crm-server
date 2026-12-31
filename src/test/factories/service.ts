import { Types } from 'mongoose';

import { type Campaign, CampaignModel } from '../../mods/campaigns/db/campaign.model.js';
import { type OutboxMessage, OutboxMessageModel } from '../../mods/mail/db/outboxMessage.model.js';
import { type Segment, SegmentModel } from '../../mods/segments/db/segment.model.js';
import { type Ticket, TicketModel } from '../../mods/tickets/db/ticket.model.js';
import {
  type TicketMessage,
  TicketMessageModel,
} from '../../mods/tickets/db/ticketMessage.model.js';
import { ROUTING_ID, TicketRoutingModel } from '../../mods/tickets/db/ticketRouting.model.js';

// Distinct records per call: names, refs and subjects carry a counter.
let counter = 0;
const next = () => (counter += 1);

/** Luhn check digit, so factory refs look like real TCK-YY-NNNNNNN-C refs. */
function luhn(digits: string): number {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 0) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return (10 - (sum % 10)) % 10;
}

/** A TCK ref unique per call in this process. */
export function ticketRef(n = next()): string {
  const seq = String(n).padStart(7, '0');
  return `TCK-26-${seq}-${luhn(`26${seq}`)}`;
}

interface PlainCondition {
  field: string;
  op: string;
  value?: string;
  values?: string[];
  days?: number;
}
/** A rule as plain data (Mongoose's inferred DocumentArray types do not accept literals). */
export interface PlainRule {
  op: 'AND' | 'OR';
  conditions: PlainCondition[];
  groups?: { op: 'AND' | 'OR'; conditions: PlainCondition[] }[];
}

/** Inserts one segment: customers in Metro Manila. */
export async function makeSegment(
  fields: Omit<Partial<Segment>, 'rule'> & { rule?: PlainRule } = {},
) {
  const n = next();
  const doc = await SegmentModel.create({
    name: `Metro Manila customers ${n}`,
    rule: {
      op: 'AND',
      conditions: [
        { field: 'LIFECYCLE', op: 'EQ', value: 'CUSTOMER' },
        { field: 'PROVINCE', op: 'EQ', value: 'Metro Manila' },
      ],
      groups: [],
    },
    ownerId: new Types.ObjectId(),
    ...fields,
  });
  return { id: String(doc._id), doc };
}

/** Inserts one DRAFT campaign on a fresh segment id unless given. */
export async function makeCampaign(fields: Partial<Campaign> = {}) {
  const n = next();
  const doc = await CampaignModel.create({
    name: `January promo ${n}`,
    segmentId: new Types.ObjectId(),
    subject: 'Bagong taon, bagong alok',
    bodyText: 'Our January rates are ready. Reply to this email for a quote.',
    ...fields,
  });
  return { id: String(doc._id), doc };
}

/** Inserts one NEW ticket for a fresh contact id, due 4 business hours later (fixed instant). */
export async function makeTicket(fields: Partial<Ticket> = {}) {
  const n = next();
  const doc = await TicketModel.create({
    ref: ticketRef(n),
    subject: `Cannot sign in to the portal ${n}`,
    description: 'The portal rejects my password since this morning.',
    contactId: new Types.ObjectId(),
    priority: 'NORMAL',
    status: 'NEW',
    firstResponseDueAt: new Date(Date.UTC(2026, 11, 28, 5, 0, 0)),
    searchTokens: ['cannot', 'sign', 'portal'],
    ...fields,
  });
  return { id: String(doc._id), doc };
}

/** Appends one public reply to a ticket (a fresh ticket id unless given). */
export async function makeTicketMessage(fields: Partial<TicketMessage> = {}) {
  const n = next();
  const doc = await TicketMessageModel.create({
    ticketId: new Types.ObjectId(),
    authorId: new Types.ObjectId(),
    authorName: 'Flordeliza Torres',
    body: `Please try the reset link we sent. (${n})`,
    public: true,
    at: new Date(Date.UTC(2026, 11, 28, 3, n % 60)),
    ...fields,
  });
  return { id: String(doc._id), doc };
}

/** Upserts the round-robin pool. */
export async function setRoutingPool(agentIds: readonly string[], cursor = 0) {
  return TicketRoutingModel.findOneAndUpdate(
    { _id: ROUTING_ID },
    { $set: { agentIds: agentIds.map((id) => new Types.ObjectId(id)), cursor } },
    { upsert: true, new: true, runValidators: true },
  );
}

/** Appends one HELD outbox message (a campaign source unless given). */
export async function makeOutboxMessage(fields: Partial<OutboxMessage> = {}) {
  const n = next();
  const doc = await OutboxMessageModel.create({
    to: `recipient${n}@example.ph`,
    toContactId: new Types.ObjectId(),
    subject: 'Bagong taon, bagong alok',
    bodyText: 'Our January rates are ready.',
    source: { kind: 'CAMPAIGN', id: new Types.ObjectId() },
    ...fields,
  });
  return { id: String(doc._id), doc };
}
