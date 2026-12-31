import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import type { PortCaller, RequestContext } from '../../../core/module.js';
import { withTransaction } from '../../../core/db/transaction.js';
import type { Ticket } from '../../../generated/graphql.js';
import { nextRef } from '../../../shared/refs/index.js';
import { TicketModel } from '../db/ticket.model.js';
import { TICKET_FIELDS, type TicketRow, toTicket } from '../dto/ticket.map.js';
import type { OpenTicketInput } from '../dto/tickets.zod.js';
import { type TicketDeps, ticketDeps } from './deps.js';
import { recordEvent } from './events.js';
import { searchTokensOf } from './load.js';
import { nextAgent } from './routing.js';
import { firstResponseDue } from './sla.js';

/** A caller that writes: reads through ports and writes the timeline in its transaction. */
export type WriteCaller = PortCaller & Pick<RequestContext, 'timeline'>;

const notReadable = (path: string, what: string) =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [{ path, rule: 'not_found', message: `${what} not found.` }],
  });

/** The contact (and company) must be records the caller may read. */
async function links(ctx: PortCaller, input: OpenTicketInput, deps: TicketDeps) {
  if (!(await ctx.records.canRead({ type: 'CONTACT', id: input.contactId }))) {
    throw notReadable('input.contactId', 'Contact');
  }
  const companyId = input.companyId ?? (await deps.contacts.companyIdOf(input.contactId));
  if (companyId && !(await ctx.records.canRead({ type: 'COMPANY', id: companyId }))) {
    if (input.companyId) throw notReadable('input.companyId', 'Company');
    return null;
  }
  return companyId ?? null;
}

/**
 * openTicket: ref from the shared TCK allocator, round-robin assignee and the first-response due
 * time, all in one transaction with the TICKET_OPENED (and TICKET_ASSIGNED) timeline entries. A
 * retried transaction allocates again, so a rolled-back attempt leaves no gap and no ticket.
 */
export async function openTicket(
  ctx: WriteCaller,
  input: OpenTicketInput,
  deps: TicketDeps = ticketDeps,
): Promise<Ticket> {
  const companyId = await links(ctx, input, deps);
  const row = await withTransaction(async (session) => {
    const now = deps.now();
    const ref = await nextRef('TCK', now, session);
    const assigneeId = await nextAgent(session, deps);
    const [doc] = await TicketModel.create(
      [
        {
          ref,
          subject: input.subject,
          description: input.description,
          contactId: new Types.ObjectId(input.contactId),
          ...(companyId ? { companyId: new Types.ObjectId(companyId) } : {}),
          priority: input.priority,
          status: 'NEW',
          ...(assigneeId ? { assigneeId: new Types.ObjectId(assigneeId) } : {}),
          firstResponseDueAt: firstResponseDue(now),
          searchTokens: searchTokensOf(ref, input.subject),
          createdAt: now,
          updatedAt: now,
        },
      ],
      { session, timestamps: false },
    );
    const created = (await TicketModel.findById(doc!._id)
      .select(TICKET_FIELDS)
      .session(session)
      .lean<TicketRow>())!;
    await recordEvent(
      ctx,
      ctx.timeline,
      created,
      {
        kind: 'TICKET_OPENED',
        summary: `Ticket ${ref} opened`,
        meta: { priority: input.priority },
        at: now,
      },
      session,
    );
    if (assigneeId) {
      await recordEvent(
        ctx,
        ctx.timeline,
        created,
        {
          kind: 'TICKET_ASSIGNED',
          summary: `Ticket ${ref} assigned by round robin`,
          meta: { assigneeId },
          at: now,
        },
        session,
      );
    }
    return created;
  });
  return toTicket(ctx, row, deps);
}
