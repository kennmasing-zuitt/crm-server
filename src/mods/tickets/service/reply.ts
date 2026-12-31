import { Types } from 'mongoose';

import { withTransaction } from '../../../core/db/transaction.js';
import type { TicketDetail } from '../../../generated/graphql.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { displayName } from '../../../shared/person/name.js';
import { TicketModel } from '../db/ticket.model.js';
import { TICKET_MESSAGE_LIMITS, TicketMessageModel } from '../db/ticketMessage.model.js';
import type { ReplyInput } from '../dto/tickets.zod.js';
import { type TicketDeps, ticketDeps } from './deps.js';
import { recordEvent } from './events.js';
import { closedTicket, loadTicket } from './load.js';
import type { WriteCaller } from './open.js';
import { ticketDetail } from './read.js';

/**
 * replyToTicket: a public reply or an internal note, with its timeline entry, in one
 * transaction. The first public reply sets firstRespondedAt (only while it is unset, so two
 * replies at once cannot both claim it) and moves NEW to OPEN. CLOSED takes nothing.
 */
export async function replyToTicket(
  ctx: WriteCaller,
  input: ReplyInput,
  deps: TicketDeps = ticketDeps,
): Promise<TicketDetail> {
  const me = requirePrincipal(ctx);
  await withTransaction(async (session) => {
    const row = await loadTicket(ctx, input.id, session);
    if (row.status === 'CLOSED') throw closedTicket();
    const now = deps.now();
    await TicketMessageModel.create(
      [
        {
          ticketId: row._id,
          authorId: new Types.ObjectId(me.id),
          authorName: displayName(me.name).slice(0, TICKET_MESSAGE_LIMITS.authorName),
          body: input.body,
          public: input.public,
          at: now,
        },
      ],
      { session },
    );
    // Always written, so a concurrent close conflicts with this transaction instead of passing it.
    const first = {
      $and: [input.public, { $eq: [{ $ifNull: ['$firstRespondedAt', null] }, null] }],
    };
    const touched = await TicketModel.updateOne(
      { _id: row._id, status: { $ne: 'CLOSED' } },
      [
        {
          $set: {
            firstRespondedAt: { $cond: [first, now, '$firstRespondedAt'] },
            status: { $cond: [{ $and: [first, { $eq: ['$status', 'NEW'] }] }, 'OPEN', '$status'] },
            version: { $cond: [first, { $add: ['$version', 1] }, '$version'] },
            updatedAt: now,
          },
        },
      ],
      { session, updatePipeline: true, timestamps: false },
    );
    if (touched.matchedCount !== 1) throw closedTicket();
    await recordEvent(
      ctx,
      ctx.timeline,
      row,
      input.public
        ? { kind: 'TICKET_REPLIED', summary: `Replied on ${row.ref}`, at: now }
        : { kind: 'TICKET_NOTE_ADDED', summary: `Internal note on ${row.ref}`, at: now },
      session,
    );
  });
  return ticketDetail(ctx, input.id, deps);
}
