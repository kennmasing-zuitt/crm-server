import type { ClientSession } from 'mongoose';

import type { PortCaller, RecordRef, TimelineWriter } from '../../../core/module.js';
import type { TicketRow } from '../dto/ticket.map.js';
import { ticketTitle } from './load.js';

type Row = Pick<TicketRow, '_id' | 'ref' | 'subject' | 'contactId' | 'companyId'>;

/**
 * The subject and linked records of a ticket's timeline entry: the ticket, plus its contact and
 * company when the writer may read them (their titles come from their own modules).
 */
export async function entryRefs(ctx: Pick<PortCaller, 'records'>, row: Row) {
  const subject: RecordRef = { type: 'TICKET', id: String(row._id), title: ticketTitle(row) };
  const links = await ctx.records.describe([
    { type: 'CONTACT', id: String(row.contactId) },
    ...(row.companyId ? [{ type: 'COMPANY' as const, id: String(row.companyId) }] : []),
  ]);
  return { subject, refs: links };
}

export interface TicketEvent {
  kind:
    | 'TICKET_OPENED'
    | 'TICKET_REPLIED'
    | 'TICKET_NOTE_ADDED'
    | 'TICKET_ASSIGNED'
    | 'TICKET_STATUS_CHANGED'
    | 'TICKET_CLOSED'
    | 'TICKET_CSAT_RECEIVED';
  summary: string;
  meta?: Record<string, string | number | null>;
  at?: Date;
}

/** One ticket timeline entry inside the caller's transaction (meta always carries the ref). */
export async function recordEvent(
  ctx: Pick<PortCaller, 'records'>,
  timeline: TimelineWriter,
  row: Row,
  event: TicketEvent,
  session: ClientSession,
) {
  const { subject, refs } = await entryRefs(ctx, row);
  await timeline.add(
    {
      kind: event.kind,
      subject,
      refs,
      summary: event.summary,
      meta: { ref: row.ref, ...event.meta },
      at: event.at,
    },
    { session },
  );
}
