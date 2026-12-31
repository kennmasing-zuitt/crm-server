import { type AppModule, stubs } from '../../core/module.js';
import type { TicketsPort } from './tickets.port.js';
import { seed } from './seed.js';

export type { TicketDateRange, TicketStats, TicketsPort } from './tickets.port.js';
export {
  AT_RISK_MINUTES,
  CSAT_TTL_DAYS,
  FIRST_RESPONSE_MINUTES,
  TICKET_LIMITS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
} from './db/ticket.model.js';

/**
 * Slice 0 stub: answers the "none" case documented on every TicketsPort method. Wave 4
 * replaces it with the real implementation (service/port.ts) behind the same export.
 */
export const ticketsPort: TicketsPort = {
  canRead: async () => false,
  describe: async () => [],
  search: async () => [],
  breachingFor: async () => [],
  messagesFor: async () => [],
  stats: async () => ({ opened: 0, slaDue: 0, slaMet: 0, csatCount: 0, csatSum: 0 }),
  onTimeline: async () => {},
};

// Every root field answers NOT_IMPLEMENTED until wave 4 fills it in (boot needs a resolver each).
export const ticketsModule: AppModule = {
  name: 'tickets',
  permissions: ['tickets:read', 'tickets:write', 'tickets:assign', 'tickets:configure'],
  resolvers: {
    Query: stubs(['tickets', 'ticket', 'ticketRouting', 'csatRequest']),
    Mutation: stubs([
      'openTicket',
      'replyToTicket',
      'setTicketStatus',
      'closeTicket',
      'assignTicket',
      'setRoutingPool',
      'submitCsat',
    ]),
  },
  seed,
};
