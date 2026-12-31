import { createHash, randomBytes } from 'node:crypto';

import type { ClientSession } from 'mongoose';

import { DAY_MS, manilaDate } from '../../../shared/time/manila.js';
import { CSAT_TTL_DAYS } from '../db/ticket.model.js';
import type { TicketRow } from '../dto/ticket.map.js';
import type { TicketDeps } from './deps.js';

/** SHA-256 hex of a CSAT token: the only form the database ever holds. */
export const csatHash = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex');

/** 32 random bytes, base64url (43 characters): unguessable, URL-safe, single use. */
export const newCsatToken = () => randomBytes(32).toString('base64url');

/**
 * The CSAT request a closing ticket sends (plan C section 6, DECISIONS 13): a fresh token whose
 * hash and 14-day expiry go on the ticket, and one HELD outbox message carrying /csat/<token>.
 * A contact without an email gets no survey: no token is made, nothing is sent.
 */
export async function csatOffer(
  row: TicketRow,
  now: Date,
  deps: Pick<TicketDeps, 'contacts' | 'mail' | 'appOrigin'>,
) {
  const [to] = await deps.contacts.emailsFor([String(row.contactId)]);
  if (!to) return { fields: {}, send: async () => {} };
  const token = newCsatToken();
  const expiresAt = new Date(now.getTime() + CSAT_TTL_DAYS * DAY_MS);
  const link = `${deps.appOrigin()}/csat/${token}`;
  const bodyText = [
    `Hello ${to.name},`,
    '',
    `Your ticket ${row.ref} "${row.subject}" is now closed.`,
    `How did we do? Rate our support from 1 to 5: ${link}`,
    '',
    `The link works once and expires on ${manilaDate(expiresAt)}.`,
  ].join('\n');
  return {
    fields: { csatTokenHash: csatHash(token), csatExpiresAt: expiresAt },
    send: async (session: ClientSession) => {
      await deps.mail.send(
        [
          {
            to: to.email,
            toContactId: to.contactId,
            subject: `How did we do on ${row.ref}?`,
            bodyText,
            source: { kind: 'CSAT', id: String(row._id) },
          },
        ],
        { session },
      );
    },
  };
}
