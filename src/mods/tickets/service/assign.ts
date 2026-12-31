import { Types } from 'mongoose';

import { withTransaction } from '../../../core/db/transaction.js';
import type { Ticket } from '../../../generated/graphql.js';
import { TicketModel } from '../db/ticket.model.js';
import { TICKET_FIELDS, type TicketRow, toTicket } from '../dto/ticket.map.js';
import { type TicketDeps, ticketDeps } from './deps.js';
import { recordEvent } from './events.js';
import { closedTicket, loadTicket } from './load.js';
import type { WriteCaller } from './open.js';
import { requireAgents } from './routing.js';

/**
 * assignTicket [tickets:assign]: an active Support Agent (AGENT_NOT_ELIGIBLE otherwise). The
 * same assignee again changes nothing; a CLOSED ticket keeps its assignee (TICKET_STATE).
 */
export async function assignTicket(
  ctx: WriteCaller,
  input: { id: string; assigneeId: string },
  deps: TicketDeps = ticketDeps,
): Promise<Ticket> {
  const [agent] = await requireAgents([input.assigneeId], deps);
  const row = await withTransaction(async (session) => {
    const current = await loadTicket(ctx, input.id, session);
    if (current.status === 'CLOSED') throw closedTicket();
    if (String(current.assigneeId ?? '') === input.assigneeId) return current;
    const now = deps.now();
    const next = await TicketModel.findOneAndUpdate(
      { _id: current._id, status: { $ne: 'CLOSED' } },
      {
        $set: { assigneeId: new Types.ObjectId(input.assigneeId), updatedAt: now },
        $inc: { version: 1 },
      },
      { returnDocument: 'after', session, timestamps: false },
    )
      .select(TICKET_FIELDS)
      .lean<TicketRow>();
    if (!next) throw closedTicket();
    await recordEvent(
      ctx,
      ctx.timeline,
      next,
      {
        kind: 'TICKET_ASSIGNED',
        summary: `${next.ref} assigned to ${agent!.name}`.slice(0, 200),
        meta: { assigneeId: input.assigneeId },
        at: now,
      },
      session,
    );
    return next;
  });
  return toTicket(ctx, row, deps);
}
