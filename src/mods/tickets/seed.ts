import type { ClientSession } from 'mongoose';

import type { SeedContext, TimelineWriter } from '../../core/module.js';
import { CUSTOMER_ACTOR } from '../../core/ports.js';
import { withTransaction } from '../../core/db/transaction.js';
import { nextRef } from '../../shared/refs/index.js';
import { DEMO_ACCOUNTS, demoEmail } from '../../shared/seed/demo.js';
import { seedId } from '../../shared/seed/seedId.js';
import { TicketModel } from './db/ticket.model.js';
import { TicketMessageModel } from './db/ticketMessage.model.js';
import { ROUTING_ID, TicketRoutingModel } from './db/ticketRouting.model.js';
import { seedPlan, type SeedTicket } from './seed/plan.js';
import { requestersFor, type SeedRequester } from './seed/requesters.js';
import { searchTokensOf, ticketTitle } from './service/load.js';
import { firstResponseDue } from './service/sla.js';

const AGENTS = DEMO_ACCOUNTS.filter((a) => a.roleKey === 'SUPPORT_AGENT').map((a) => ({
  id: String(seedId(`users:${demoEmail(a)}`)),
  name: `${a.given} ${a.family}`,
}));

async function insert(
  plan: SeedTicket,
  requester: SeedRequester,
  write: (agent: number) => TimelineWriter,
  customer: TimelineWriter,
  session: ClientSession,
) {
  const agent = AGENTS[plan.agent ?? plan.n % 3]!;
  const ref = await nextRef('TCK', plan.createdAt, session);
  const row = {
    _id: seedId(`tickets:${plan.n + 1}`),
    ref,
    subject: plan.subject,
    description: plan.description,
    contactId: requester.contactId,
    ...(requester.companyId ? { companyId: requester.companyId } : {}),
    priority: plan.priority,
    status: plan.status,
    ...(plan.agent === null ? {} : { assigneeId: agent.id }),
    firstResponseDueAt: firstResponseDue(plan.createdAt),
    ...(plan.firstRespondedAt ? { firstRespondedAt: plan.firstRespondedAt } : {}),
    ...(plan.closedAt ? { closedAt: plan.closedAt } : {}),
    ...(plan.csat ? { csat: plan.csat } : {}),
    searchTokens: searchTokensOf(ref, plan.subject),
    lastActivityAt: plan.firstRespondedAt ?? plan.createdAt,
    version: plan.version,
    createdAt: plan.createdAt,
    updatedAt: plan.csat?.at ?? plan.closedAt ?? plan.firstRespondedAt ?? plan.createdAt,
  };
  await TicketModel.create([row], { session, timestamps: false });
  const writer = write(plan.agent ?? plan.n % 3);
  const subject = { type: 'TICKET' as const, id: String(row._id), title: ticketTitle(row) };
  const refs = requester.refs;
  const add = (
    kind: string,
    summary: string,
    at: Date,
    meta: Record<string, string | number> = {},
    by: TimelineWriter = writer,
  ) => by.add({ kind, subject, refs, summary, meta: { ref, ...meta }, at }, { session });
  await add('TICKET_OPENED', `Ticket ${ref} opened`, plan.createdAt, { priority: plan.priority });
  const message = (body: string, isPublic: boolean, at: Date) =>
    TicketMessageModel.create(
      [
        {
          ticketId: row._id,
          authorId: agent.id,
          authorName: agent.name,
          body,
          public: isPublic,
          at,
        },
      ],
      { session },
    );
  if (plan.note) {
    const at = new Date(plan.createdAt.getTime() + 60_000);
    await message('Checked the account history; see the previous order.', false, at);
    await add('TICKET_NOTE_ADDED', `Internal note on ${ref}`, at);
  }
  if (plan.firstRespondedAt) {
    await message(
      'Salamat po. We are on it and will update you within the day.',
      true,
      plan.firstRespondedAt,
    );
    await add('TICKET_REPLIED', `Replied on ${ref}`, plan.firstRespondedAt);
  }
  if (plan.closedAt) await add('TICKET_CLOSED', `${ref} closed`, plan.closedAt);
  if (plan.csat)
    await add(
      'TICKET_CSAT_RECEIVED',
      `CSAT ${plan.csat.score} of 5 on ${ref}`,
      plan.csat.at,
      { score: plan.csat.score },
      customer,
    );
}

/**
 * 45 demo tickets (5 breaching, 10 closed with CSAT) and the 3-agent routing pool. Idempotent:
 * ticket `_id` = seedId('tickets:<n>'); an existing ticket is left as it is, and its ref and
 * timeline entries are only written on first insert (each ticket in one transaction). Each ticket
 * links its contact's company; agents write their own entries, the CSAT answer is the Customer's.
 */
export async function seed(ctx: SeedContext): Promise<void> {
  await TicketRoutingModel.updateOne(
    { _id: ROUTING_ID },
    { $setOnInsert: { agentIds: AGENTS.map((a) => a.id), cursor: 0 } },
    { upsert: true },
  );
  const plans = seedPlan(ctx.now);
  const requesters = await requestersFor(ctx, plans.length);
  const writers = AGENTS.map((a) => ctx.timelineAs(a));
  const customer = ctx.timelineAs(CUSTOMER_ACTOR);
  let created = 0;
  for (const plan of plans) {
    if (await TicketModel.exists({ _id: seedId(`tickets:${plan.n + 1}`) })) continue;
    await withTransaction((session) =>
      insert(plan, requesters[plan.n]!, (i) => writers[i]!, customer, session),
    );
    created += 1;
  }
  ctx.log(`  tickets: ${created} created, ${plans.length - created} kept`);
}
