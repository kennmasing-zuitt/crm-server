import type { AppModule } from '../../core/module.js';
import { ticketsMutation, ticketsQuery } from './resolvers/index.js';
import { seed } from './seed.js';
import {
  breachingFor,
  canRead,
  describe,
  messagesFor,
  onTimeline,
  search,
  stats,
} from './service/port.js';
import type { TicketsPort } from './tickets.port.js';

export type { TicketDateRange, TicketStats, TicketsPort } from './tickets.port.js';
export {
  AT_RISK_MINUTES,
  CSAT_TTL_DAYS,
  FIRST_RESPONSE_MINUTES,
  TICKET_LIMITS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
} from './db/ticket.model.js';
export { csatRouter } from './http/csatRouter.js';

/** The real TicketsPort (plan C section 1): each method answers its documented "none" case. */
export const ticketsPort: TicketsPort = {
  canRead,
  describe,
  search,
  breachingFor: (ctx, limit) => breachingFor(ctx, limit),
  messagesFor,
  stats: (range) => stats(range),
  onTimeline,
};

export const ticketsModule: AppModule = {
  name: 'tickets',
  permissions: ['tickets:read', 'tickets:write', 'tickets:assign', 'tickets:configure'],
  resolvers: { Query: ticketsQuery, Mutation: ticketsMutation },
  seed,
};
