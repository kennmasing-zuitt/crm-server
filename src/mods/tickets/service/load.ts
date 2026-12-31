import { type ClientSession, Types } from 'mongoose';

import type { PortCaller } from '../../../core/module.js';
import { AppError } from '../../../core/errors/AppError.js';
import { notFoundInScope, scopeFilter } from '../../../shared/authz/scope.js';
import { TicketModel } from '../db/ticket.model.js';
import { TICKET_FIELDS, type TicketRow } from '../dto/ticket.map.js';

/**
 * The repository filter for reading tickets (plan C section 4: O = the assignee). Every role
 * holding tickets:read has A today; the filter still runs so a narrower letter takes effect.
 */
export const readScope = (ctx: PortCaller) => scopeFilter(ctx, 'tickets:read', 'assigneeId');

/**
 * One ticket inside the caller's tickets:read scope, or NOT_FOUND (audited SCOPE) when it is
 * missing or out of scope, so the two cannot be told apart (graft 8).
 */
export async function loadTicket(
  ctx: PortCaller,
  id: string,
  session?: ClientSession,
): Promise<TicketRow> {
  const scope = await readScope(ctx);
  const row = await TicketModel.findOne({ _id: new Types.ObjectId(id), ...scope })
    .select(TICKET_FIELDS)
    .session(session ?? null)
    .lean<TicketRow>();
  if (!row) throw await notFoundInScope(ctx, 'Ticket', { type: 'TICKET', id }, 'tickets:read');
  return row;
}

/** The ticket changed since the caller read it. */
export const versionConflict = (current: number) =>
  new AppError('VERSION_CONFLICT', 'This ticket changed since you opened it. Reload and retry.', {
    currentVersion: current,
  });

export const closedTicket = () =>
  new AppError('TICKET_STATE', 'This ticket is closed and cannot change.');

/** Lowercased subject words and the ref, for prefix search (ticket model searchTokens). */
export function searchTokensOf(ref: string, subject: string): string[] {
  const words = subject
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0);
  return [...new Set([ref.toLowerCase(), ...words])].slice(0, 40);
}

/** The RecordRef title of a ticket: "TCK-… subject", at most 120 characters. */
export const ticketTitle = (row: Pick<TicketRow, 'ref' | 'subject'>) =>
  `${row.ref} ${row.subject}`.slice(0, 120);
