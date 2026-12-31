import type { ClientSession } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import { withTransaction } from '../../../core/db/transaction.js';
import type { TimelineWriter } from '../../../core/module.js';
import type { CsatRequest } from '../../../generated/graphql.js';
import { TicketModel } from '../db/ticket.model.js';
import { CSAT_TOKEN, type SubmitCsatInput } from '../dto/tickets.zod.js';
import { csatHash } from './csatOffer.js';
import { type TicketDeps, ticketDeps } from './deps.js';
import { ticketTitle } from './load.js';

const invalid = () =>
  new AppError('CSAT_TOKEN_INVALID', 'This survey link is not valid or has expired.');
const used = () =>
  new AppError('CSAT_ALREADY_SUBMITTED', 'Thank you. This survey has already been answered.');

interface Held {
  _id: unknown;
  ref: string;
  subject: string;
  contactId: unknown;
  csat?: unknown;
  csatExpiresAt?: Date | null;
}

/** The ticket behind a token, checked: unknown or expired = CSAT_TOKEN_INVALID; used = SUBMITTED. */
async function held(token: string, now: Date, session?: ClientSession): Promise<Held> {
  if (!CSAT_TOKEN.test(token)) throw invalid();
  const row = await TicketModel.findOne({ csatTokenHash: csatHash(token) })
    .select('ref subject contactId csat csatExpiresAt')
    .session(session ?? null)
    .lean<Held>();
  if (!row) throw invalid();
  if (row.csat) throw used();
  if (!row.csatExpiresAt || row.csatExpiresAt <= now) throw invalid();
  return row;
}

/** csatRequest [public]: what the survey page shows. The token is never logged or echoed. */
export async function csatRequest(
  token: string,
  deps: Pick<TicketDeps, 'now'> = ticketDeps,
): Promise<CsatRequest> {
  const row = await held(token, deps.now());
  return { ticketRef: row.ref, subject: row.subject, expiresAt: row.csatExpiresAt! };
}

/**
 * submitCsat [public]: single use. The write is a compare-and-set on "no answer yet and not
 * expired", so two submissions at once store exactly one; the loser gets CSAT_ALREADY_SUBMITTED.
 * TICKET_CSAT_RECEIVED goes on the ticket's (and the contact's) timeline in the same transaction,
 * through `timeline`: ctx.customerTimeline, the system writer whose actor is "Customer".
 */
export async function submitCsat(
  input: SubmitCsatInput,
  timeline: TimelineWriter,
  deps: TicketDeps = ticketDeps,
): Promise<boolean> {
  await withTransaction(async (session) => {
    const now = deps.now();
    const row = await held(input.token, now, session);
    const answer = {
      score: input.score,
      at: now,
      ...(input.comment ? { comment: input.comment } : {}),
    };
    const stored = await TicketModel.updateOne(
      { _id: row._id, csat: null, csatExpiresAt: { $gt: now } },
      { $set: { csat: answer, updatedAt: now }, $inc: { version: 1 } },
      { session, timestamps: false, runValidators: true },
    );
    if (stored.modifiedCount !== 1) throw used();
    const [contact] = await deps.contacts.emailsFor([String(row.contactId)]);
    const subject = { type: 'TICKET' as const, id: String(row._id), title: ticketTitle(row) };
    const refs = contact
      ? [{ type: 'CONTACT' as const, id: contact.contactId, title: contact.name }]
      : [];
    await timeline.add(
      {
        kind: 'TICKET_CSAT_RECEIVED',
        subject,
        refs,
        summary: `CSAT ${input.score} of 5 on ${row.ref}`,
        meta: { ref: row.ref, score: input.score },
        at: now,
      },
      { session },
    );
  });
  return true;
}
