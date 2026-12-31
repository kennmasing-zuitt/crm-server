import { Types } from 'mongoose';

import type { PortCaller } from '../../../core/module.js';
import { AppError } from '../../../core/errors/AppError.js';
import type { TicketDetail, TicketPage } from '../../../generated/graphql.js';
import { TicketModel } from '../db/ticket.model.js';
import { TicketMessageModel } from '../db/ticketMessage.model.js';
import type { TicketsInput } from '../dto/tickets.zod.js';
import {
  type MessageRow,
  TICKET_FIELDS,
  type TicketRow,
  toMessage,
  toTickets,
} from '../dto/ticket.map.js';
import { type TicketDeps, ticketDeps } from './deps.js';
import { loadTicket, readScope } from './load.js';
import { slaFilter } from './sla.js';

interface Cursor {
  a: 0 | 1;
  d: Date;
  i: Types.ObjectId;
}

const encode = (row: TicketRow) =>
  Buffer.from(
    JSON.stringify({
      a: row.firstRespondedAt ? 1 : 0,
      d: row.firstResponseDueAt.toISOString(),
      i: String(row._id),
    }),
  ).toString('base64url');

function decode(cursor: string): Cursor {
  const invalid = new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [{ path: 'cursor', rule: 'invalid', message: 'Not a valid cursor.' }],
  });
  try {
    const raw = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    const d = new Date(String(raw.d));
    if ((raw.a !== 0 && raw.a !== 1) || Number.isNaN(d.getTime())) throw invalid;
    if (typeof raw.i !== 'string' || !/^[0-9a-f]{24}$/.test(raw.i)) throw invalid;
    return { a: raw.a, d, i: new Types.ObjectId(raw.i) };
  } catch {
    throw invalid;
  }
}

/** The repository filter for tickets(filter): scope first, then each filter field. */
async function baseFilter(ctx: PortCaller, input: TicketsInput, now: Date) {
  const { filter } = input;
  const and: Record<string, unknown>[] = [await readScope(ctx)];
  if (filter.status) and.push({ status: filter.status });
  if (filter.mine) and.push({ assigneeId: new Types.ObjectId(ctx.principal!.id) });
  if (filter.contactId) and.push({ contactId: new Types.ObjectId(filter.contactId) });
  if (filter.companyId) and.push({ companyId: new Types.ObjectId(filter.companyId) });
  if (filter.slaState) and.push(slaFilter(filter.slaState, now));
  return { $and: and };
}

/**
 * tickets(filter, cursor, first): most urgent SLA first = unanswered before answered, then the
 * earliest first-response due time, then id. Keyset paging on exactly that order.
 */
export async function listTickets(
  ctx: PortCaller,
  input: TicketsInput,
  deps: TicketDeps = ticketDeps,
): Promise<TicketPage> {
  const now = deps.now();
  const base = await baseFilter(ctx, input, now);
  const after = input.cursor ? decode(input.cursor) : null;
  const pipeline: Record<string, unknown>[] = [
    { $match: base },
    { $addFields: { answered: { $cond: [{ $ifNull: ['$firstRespondedAt', false] }, 1, 0] } } },
  ];
  if (after) {
    pipeline.push({
      $match: {
        $or: [
          { answered: { $gt: after.a } },
          { answered: after.a, firstResponseDueAt: { $gt: after.d } },
          { answered: after.a, firstResponseDueAt: after.d, _id: { $gt: after.i } },
        ],
      },
    });
  }
  pipeline.push(
    { $sort: { answered: 1, firstResponseDueAt: 1, _id: 1 } },
    { $limit: input.first + 1 },
    { $project: Object.fromEntries(TICKET_FIELDS.split(' ').map((field) => [field, 1])) },
  );
  const [rows, total] = await Promise.all([
    TicketModel.aggregate<TicketRow>(pipeline as never),
    TicketModel.countDocuments(base),
  ]);
  const page = rows.slice(0, input.first);
  return {
    items: await toTickets(ctx, page, deps),
    total,
    nextCursor: rows.length > input.first ? encode(page[page.length - 1]!) : null,
  };
}

/** Every message of a ticket already known to be readable, oldest first. */
export async function messagesOf(ticketId: Types.ObjectId) {
  const rows = await TicketMessageModel.find({ ticketId })
    .sort({ at: 1, _id: 1 })
    .lean<MessageRow[]>();
  return rows.map(toMessage);
}

/** ticket(id): NOT_FOUND when missing or out of scope. */
export async function ticketDetail(
  ctx: PortCaller,
  id: string,
  deps: TicketDeps = ticketDeps,
): Promise<TicketDetail> {
  const row = await loadTicket(ctx, id);
  const [ticket] = await toTickets(ctx, [row], deps);
  return { ticket: ticket!, messages: await messagesOf(row._id) };
}
