import type { Types } from 'mongoose';

import type { PortCaller, RecordRef, RecordRefInput } from '../../../core/module.js';
import type { Ticket, TicketMessage } from '../../../generated/graphql.js';
import type { TicketDeps } from '../service/deps.js';
import { slaStateOf } from '../service/sla.js';

/** A ticket as read with .lean() (never the CSAT token hash). */
export interface TicketRow {
  _id: Types.ObjectId;
  ref: string;
  subject: string;
  description: string;
  contactId: Types.ObjectId;
  companyId?: Types.ObjectId | null;
  priority: Ticket['priority'];
  status: Ticket['status'];
  assigneeId?: Types.ObjectId | null;
  firstResponseDueAt: Date;
  firstRespondedAt?: Date | null;
  closedAt?: Date | null;
  csat?: { score: number; comment?: string | null; at: Date } | null;
  csatExpiresAt?: Date | null;
  lastActivityAt?: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface MessageRow {
  _id: Types.ObjectId;
  authorId: Types.ObjectId;
  authorName: string;
  body: string;
  public: boolean;
  at: Date;
}

/** Every field the DTO needs; csatTokenHash is select:false and stays out. */
export const TICKET_FIELDS =
  'ref subject description contactId companyId priority status assigneeId firstResponseDueAt ' +
  'firstRespondedAt closedAt csat csatExpiresAt lastActivityAt version createdAt updatedAt';

const key = (ref: RecordRefInput) => `${ref.type}:${ref.id}`;

/** Complete Ticket DTOs: titles the caller may read (others null), assignees as UserRef. */
export async function toTickets(
  ctx: PortCaller,
  rows: readonly TicketRow[],
  deps: Pick<TicketDeps, 'users' | 'now'>,
): Promise<Ticket[]> {
  if (!rows.length) return [];
  const links: RecordRefInput[] = rows.flatMap((row) => [
    { type: 'CONTACT' as const, id: String(row.contactId) },
    ...(row.companyId ? [{ type: 'COMPANY' as const, id: String(row.companyId) }] : []),
  ]);
  const [titles, people] = await Promise.all([
    ctx.records.describe(links),
    deps.users.refsOf(rows.flatMap((row) => (row.assigneeId ? [String(row.assigneeId)] : []))),
  ]);
  const byRef = new Map<string, RecordRef>(titles.map((ref) => [key(ref), ref]));
  const byUser = new Map(people.map((person) => [person.id, person]));
  const now = deps.now();
  return rows.map((row) => ({
    id: String(row._id),
    ref: row.ref,
    subject: row.subject,
    description: row.description,
    contactId: String(row.contactId),
    contact: byRef.get(`CONTACT:${String(row.contactId)}`) ?? null,
    companyId: row.companyId ? String(row.companyId) : null,
    company: row.companyId ? (byRef.get(`COMPANY:${String(row.companyId)}`) ?? null) : null,
    priority: row.priority,
    status: row.status,
    assignee: row.assigneeId ? (byUser.get(String(row.assigneeId)) ?? null) : null,
    firstResponseDueAt: row.firstResponseDueAt,
    firstRespondedAt: row.firstRespondedAt ?? null,
    slaState: slaStateOf(row, now),
    closedAt: row.closedAt ?? null,
    csat: row.csat
      ? { score: row.csat.score, comment: row.csat.comment ?? null, at: row.csat.at }
      : null,
    lastActivityAt: row.lastActivityAt ?? null,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export async function toTicket(
  ctx: PortCaller,
  row: TicketRow,
  deps: Pick<TicketDeps, 'users' | 'now'>,
): Promise<Ticket> {
  const [ticket] = await toTickets(ctx, [row], deps);
  return ticket!;
}

/** author.name is the snapshot taken when the message was written. */
export const toMessage = (row: MessageRow): TicketMessage => ({
  id: String(row._id),
  author: { id: String(row.authorId), name: row.authorName },
  body: row.body,
  public: row.public,
  at: row.at,
});
