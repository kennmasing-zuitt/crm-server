import type { RequestContext } from '../../../core/module.js';
import type { MutationResolvers, QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import {
  AssignArgs,
  CloseArgs,
  IdArgs,
  OpenTicketArgs,
  PoolArgs,
  ReplyArgs,
  StatusArgs,
  SubmitCsatArgs,
  TicketsArgs,
  TokenArgs,
} from '../dto/tickets.zod.js';
import { assignTicket } from '../service/assign.js';
import { csatRequest, submitCsat } from '../service/csat.js';
import { openTicket } from '../service/open.js';
import { listTickets, ticketDetail } from '../service/read.js';
import { replyToTicket } from '../service/reply.js';
import { getRouting, setRoutingPool } from '../service/routing.js';
import { closeTicket, setTicketStatus } from '../service/status.js';

type Ctx = RequestContext;

/** Root resolvers: parse the arguments (VALIDATION_ERROR), then one service call each. */
export const ticketsQuery: Pick<
  QueryResolvers<Ctx>,
  'tickets' | 'ticket' | 'ticketRouting' | 'csatRequest'
> = {
  tickets: (_p, args, ctx) => listTickets(ctx, parse(TicketsArgs, args)),
  ticket: (_p, args, ctx) => ticketDetail(ctx, parse(IdArgs, args).id),
  ticketRouting: () => getRouting(),
  csatRequest: (_p, args) => csatRequest(parse(TokenArgs, args).token),
};

export const ticketsMutation: Pick<
  MutationResolvers<Ctx>,
  | 'openTicket'
  | 'replyToTicket'
  | 'setTicketStatus'
  | 'closeTicket'
  | 'assignTicket'
  | 'setRoutingPool'
  | 'submitCsat'
> = {
  openTicket: (_p, args, ctx) => openTicket(ctx, parse(OpenTicketArgs, args).input),
  replyToTicket: (_p, args, ctx) => replyToTicket(ctx, parse(ReplyArgs, args)),
  setTicketStatus: (_p, args, ctx) => setTicketStatus(ctx, parse(StatusArgs, args)),
  closeTicket: (_p, args, ctx) => closeTicket(ctx, parse(CloseArgs, args)),
  assignTicket: (_p, args, ctx) => assignTicket(ctx, parse(AssignArgs, args)),
  setRoutingPool: (_p, args) => setRoutingPool(parse(PoolArgs, args).agentIds),
  submitCsat: (_p, args, ctx) => submitCsat(parse(SubmitCsatArgs, args), ctx.customerTimeline),
};
