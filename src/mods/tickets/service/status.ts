import type { ClientSession } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import { withTransaction } from '../../../core/db/transaction.js';
import type { Ticket } from '../../../generated/graphql.js';
import { TicketModel } from '../db/ticket.model.js';
import { TICKET_FIELDS, type TicketRow, toTicket } from '../dto/ticket.map.js';
import type { StatusInput } from '../dto/tickets.zod.js';
import { csatOffer } from './csatOffer.js';
import { type TicketDeps, ticketDeps } from './deps.js';
import { recordEvent } from './events.js';
import { closedTicket, loadTicket, versionConflict } from './load.js';
import type { WriteCaller } from './open.js';

/**
 * Compare-and-set on {version, not CLOSED}. On a miss, the fresh read says why: CLOSED is
 * TICKET_STATE, anything else a stale version.
 */
async function swap(
  row: TicketRow,
  expectedVersion: number,
  set: Record<string, unknown>,
  session: ClientSession,
  now: Date,
): Promise<TicketRow> {
  if (row.status === 'CLOSED') throw closedTicket();
  if (row.version !== expectedVersion) throw versionConflict(row.version);
  const next = await TicketModel.findOneAndUpdate(
    { _id: row._id, version: expectedVersion, status: { $ne: 'CLOSED' } },
    { $set: { ...set, updatedAt: now }, $inc: { version: 1 } },
    { returnDocument: 'after', session, timestamps: false, runValidators: true },
  )
    .select(TICKET_FIELDS)
    .lean<TicketRow>();
  if (!next) throw versionConflict(row.version);
  return next;
}

/** setTicketStatus: any status but CLOSED (closeTicket sends the CSAT request). */
export async function setTicketStatus(
  ctx: WriteCaller,
  input: StatusInput,
  deps: TicketDeps = ticketDeps,
): Promise<Ticket> {
  if (input.status === 'CLOSED') {
    throw new AppError('TICKET_STATE', 'Close the ticket with Close, which sends the survey.');
  }
  const row = await withTransaction(async (session) => {
    const current = await loadTicket(ctx, input.id, session);
    if (current.status === input.status && current.version === input.expectedVersion) {
      return current;
    }
    const now = deps.now();
    const next = await swap(current, input.expectedVersion, { status: input.status }, session, now);
    await recordEvent(
      ctx,
      ctx.timeline,
      next,
      {
        kind: 'TICKET_STATUS_CHANGED',
        summary: `${next.ref} moved from ${current.status} to ${input.status}`,
        meta: { from: current.status, to: input.status },
        at: now,
      },
      session,
    );
    return next;
  });
  return toTicket(ctx, row, deps);
}

/**
 * closeTicket: CLOSED + closedAt, and when the contact has an email a one-time CSAT link (only
 * its SHA-256 is stored, 14 days) written to the outbox as a HELD message, with TICKET_CLOSED on
 * the timeline, all in one transaction. The token exists only inside the outbox message body.
 */
export async function closeTicket(
  ctx: WriteCaller,
  input: { id: string; expectedVersion: number },
  deps: TicketDeps = ticketDeps,
): Promise<Ticket> {
  const row = await withTransaction(async (session) => {
    const current = await loadTicket(ctx, input.id, session);
    const now = deps.now();
    const offer = await csatOffer(current, now, deps);
    const next = await swap(
      current,
      input.expectedVersion,
      { status: 'CLOSED', closedAt: now, ...offer.fields },
      session,
      now,
    );
    await offer.send(session);
    await recordEvent(
      ctx,
      ctx.timeline,
      next,
      {
        kind: 'TICKET_CLOSED',
        summary: `${next.ref} closed`,
        at: now,
      },
      session,
    );
    return next;
  });
  return toTicket(ctx, row, deps);
}
