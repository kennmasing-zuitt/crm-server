import type { SlaState } from '../../../generated/graphql.js';
import { addBusinessMinutes, businessMinutesBetween } from '../../../shared/time/business.js';
import { AT_RISK_MINUTES, FIRST_RESPONSE_MINUTES } from '../db/ticket.model.js';

/**
 * First-response SLA (plan C section 6, SYNTHESIS graft 9): 4 business hours, Mon-Fri 09:00-18:00
 * Manila minus PH non-working days (shared/time/business.ts).
 */
export const firstResponseDue = (createdAt: Date) =>
  addBusinessMinutes(createdAt, FIRST_RESPONSE_MINUTES);

export interface SlaFacts {
  firstResponseDueAt: Date;
  firstRespondedAt?: Date | null;
}

/**
 * slaState at read. Answered: MET when the first public reply came on or before the due time,
 * otherwise BREACHED. Unanswered: BREACHED from the due time on, AT_RISK with under 60 business
 * minutes left, otherwise ON_TRACK. The status does not stop the clock: only a public reply does.
 */
export function slaStateOf(ticket: SlaFacts, now: Date = new Date()): SlaState {
  const due = ticket.firstResponseDueAt;
  if (ticket.firstRespondedAt) return ticket.firstRespondedAt <= due ? 'MET' : 'BREACHED';
  if (now >= due) return 'BREACHED';
  return businessMinutesBetween(now, due) < AT_RISK_MINUTES ? 'AT_RISK' : 'ON_TRACK';
}

/**
 * The Mongo filter selecting exactly the tickets slaStateOf puts in `state` at `now`. AT_RISK is
 * "now < due < now + 60 business minutes", the same order as businessMinutesBetween.
 */
export function slaFilter(state: SlaState, now: Date = new Date()): Record<string, unknown> {
  const unanswered = { firstRespondedAt: null };
  const riskEdge = addBusinessMinutes(now, AT_RISK_MINUTES);
  switch (state) {
    case 'MET':
      return {
        firstRespondedAt: { $ne: null },
        $expr: { $lte: ['$firstRespondedAt', '$firstResponseDueAt'] },
      };
    case 'BREACHED':
      return {
        $or: [
          { ...unanswered, firstResponseDueAt: { $lte: now } },
          {
            firstRespondedAt: { $ne: null },
            $expr: { $gt: ['$firstRespondedAt', '$firstResponseDueAt'] },
          },
        ],
      };
    case 'AT_RISK':
      return { ...unanswered, firstResponseDueAt: { $gt: now, $lt: riskEdge } };
    case 'ON_TRACK':
      return { ...unanswered, firstResponseDueAt: { $gte: riskEdge } };
  }
}
