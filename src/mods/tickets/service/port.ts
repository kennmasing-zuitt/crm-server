import { isValidObjectId, Types } from 'mongoose';

import type { PortCaller, SearchHit, TimelineHook } from '../../../core/module.js';
import type { TicketMessage } from '../../../generated/graphql.js';
import { addBusinessMinutes } from '../../../shared/time/business.js';
import { addDays, manilaInstant } from '../../../shared/time/manila.js';
import { AT_RISK_MINUTES, TicketModel } from '../db/ticket.model.js';
import { TICKET_FIELDS, type TicketRow, toTickets } from '../dto/ticket.map.js';
import type { TicketDateRange, TicketStats } from '../tickets.port.js';
import { type TicketDeps, ticketDeps } from './deps.js';
import { readScope, ticketTitle } from './load.js';
import { messagesOf } from './read.js';

const MAX_IDS = 200;
const holds = (ctx: PortCaller) => ctx.scopes.has('tickets:read') && ctx.principal !== null;
const oids = (ids: readonly string[]) =>
  [...new Set(ids)]
    .filter((id) => isValidObjectId(id))
    .slice(0, MAX_IDS)
    .map((id) => new Types.ObjectId(id));

/** Ids of the given tickets inside the caller's scope ([] without the key). */
async function readable(ctx: PortCaller, ids: readonly string[]) {
  if (!holds(ctx) || !ids.length) return [];
  return TicketModel.find({ _id: { $in: oids(ids) }, ...(await readScope(ctx)) })
    .select('ref subject status description contactId createdAt')
    .lean<
      Array<
        Pick<
          TicketRow,
          '_id' | 'ref' | 'subject' | 'status' | 'description' | 'contactId' | 'createdAt'
        >
      >
    >();
}

export async function canRead(ctx: PortCaller, id: string) {
  return (await readable(ctx, [id])).length === 1;
}

export async function describe(ctx: PortCaller, ids: readonly string[]) {
  const rows = new Map((await readable(ctx, ids)).map((row) => [String(row._id), row]));
  return ids.flatMap((id) => {
    const row = rows.get(id);
    return row ? [{ id, title: ticketTitle(row) }] : [];
  });
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (status: string) => status.charAt(0) + status.slice(1).toLowerCase();

/** Prefix match of every word of q on the ref or a subject word, in scope, newest first. */
export async function search(ctx: PortCaller, q: string, first: number): Promise<SearchHit[]> {
  if (!holds(ctx)) return [];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5);
  if (!words.length) return [];
  const rows = await TicketModel.find({
    ...(await readScope(ctx)),
    $and: words.map((w) => ({ searchTokens: { $regex: `^${escape(w)}` } })),
  })
    .select('ref subject status')
    .sort({ createdAt: -1, _id: -1 })
    .limit(Math.min(first, 8))
    .lean<Array<Pick<TicketRow, '_id' | 'ref' | 'subject' | 'status'>>>();
  return rows.map((row) => ({
    type: 'TICKET',
    id: String(row._id),
    title: ticketTitle(row),
    subtitle: word(row.status),
  }));
}

/** Open, unanswered, BREACHED or AT_RISK tickets in scope, earliest due first. */
export async function breachingFor(ctx: PortCaller, limit = 50, deps: TicketDeps = ticketDeps) {
  if (!holds(ctx)) return [];
  const now = deps.now();
  const rows = await TicketModel.find({
    ...(await readScope(ctx)),
    status: { $nin: ['RESOLVED', 'CLOSED'] },
    firstRespondedAt: null,
    firstResponseDueAt: { $lt: addBusinessMinutes(now, AT_RISK_MINUTES) },
  })
    .select(TICKET_FIELDS)
    .sort({ firstResponseDueAt: 1, _id: 1 })
    .limit(Math.max(1, Math.min(limit, 200)))
    .lean<TicketRow[]>();
  return toTickets(ctx, rows, deps);
}

/** messagesFor: the opening request (description, by the contact), then the messages oldest first. */
export async function messagesFor(ctx: PortCaller, ticketId: string): Promise<TicketMessage[]> {
  const [row] = await readable(ctx, [ticketId]);
  if (!row) return [];
  const contactId = String(row.contactId);
  const [contact] = await ctx.records.describe([{ type: 'CONTACT', id: contactId }]);
  const opening: TicketMessage = {
    id: String(row._id),
    at: row.createdAt,
    author: { id: contactId, name: contact?.title ?? 'Customer' },
    body: row.description,
    public: true,
  };
  return [opening, ...(await messagesOf(row._id))];
}

/** Company-wide counts over Manila dates start..end inclusive. */
export async function stats(range: TicketDateRange, now = new Date()): Promise<TicketStats> {
  const span = { $gte: manilaInstant(range.start), $lt: manilaInstant(addDays(range.end, 1)) };
  const due = {
    firstResponseDueAt: span,
    $or: [{ firstResponseDueAt: { $lte: now } }, { firstRespondedAt: { $ne: null } }],
  };
  const [opened, slaDue, slaMet, csat] = await Promise.all([
    TicketModel.countDocuments({ createdAt: span }),
    TicketModel.countDocuments(due),
    TicketModel.countDocuments({
      ...due,
      $expr: { $lte: ['$firstRespondedAt', '$firstResponseDueAt'] },
      firstRespondedAt: { $ne: null },
    }),
    TicketModel.aggregate<{ n: number; sum: number }>([
      { $match: { 'csat.at': span } },
      { $group: { _id: null, n: { $sum: 1 }, sum: { $sum: '$csat.score' } } },
    ]),
  ]);
  return { opened, slaDue, slaMet, csatCount: csat[0]?.n ?? 0, csatSum: csat[0]?.sum ?? 0 };
}

/**
 * Customer-touch kinds (contract/timeline-kinds.json, activity: true). Tickets may not import the
 * timeline module, so the list is kept here and a test pins it to the contract file.
 */
export const TOUCH_KINDS: ReadonlySet<string> = new Set([
  'EMAIL_LOGGED',
  'CALL_LOGGED',
  'MEETING_LOGGED',
  'NOTE_LOGGED',
  'TASK_COMPLETED',
  'TICKET_REPLIED',
]);

/** lastActivityAt = entry.at on every TICKET ref of a touch kind, never backwards. */
export const onTimeline: TimelineHook = async (entry, { session }) => {
  if (!TOUCH_KINDS.has(entry.kind)) return;
  const ids = oids(entry.refs.filter((ref) => ref.type === 'TICKET').map((ref) => ref.id));
  if (!ids.length) return;
  await TicketModel.updateMany(
    { _id: { $in: ids }, $or: [{ lastActivityAt: null }, { lastActivityAt: { $lt: entry.at } }] },
    { $set: { lastActivityAt: entry.at } },
    { session, timestamps: false },
  );
};
