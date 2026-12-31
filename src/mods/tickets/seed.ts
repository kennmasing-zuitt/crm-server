import type { ClientSession } from 'mongoose';

import type { SeedContext, TimelineWriter } from '../../core/module.js';
import { withTransaction } from '../../core/db/transaction.js';
import { nextRef } from '../../shared/refs/index.js';
import { DEMO_ACCOUNTS, demoEmail } from '../../shared/seed/demo.js';
import { seedId } from '../../shared/seed/seedId.js';
import { contactsPort } from '../contacts/index.js';
import { TicketModel } from './db/ticket.model.js';
import { TicketMessageModel } from './db/ticketMessage.model.js';
import { ROUTING_ID, TicketRoutingModel } from './db/ticketRouting.model.js';
import { seedPlan, type SeedTicket } from './seed/plan.js';
import { searchTokensOf, ticketTitle } from './service/load.js';
import { firstResponseDue } from './service/sla.js';

const AGENTS = DEMO_ACCOUNTS.filter((a) => a.roleKey === 'SUPPORT_AGENT').map((a) => ({
  id: String(seedId(`users:${demoEmail(a)}`)),
  name: `${a.given} ${a.family}`,
}));

/** Seeded contacts in a stable order; before contacts exist, plan C's seedId('contacts:<n>'). */
async function contactsFor(count: number) {
  const { ids } = await contactsPort.segmentQuery({}, { limit: count });
  const list = ids.length
    ? ids
    : [...Array(count)].map((_, n) => String(seedId(`contacts:${n + 1}`)));
  const named = new Map((await contactsPort.emailsFor(list)).map((c) => [c.contactId, c.name]));
  return list.map((id) => ({ id, name: named.get(id) ?? null }));
}

async function insert(
  plan: SeedTicket,
  contact: { id: string; name: string | null },
  write: (agent: number) => TimelineWriter,
  session: ClientSession,
) {
  const agent = AGENTS[plan.agent ?? plan.n % 3]!;
  const ref = await nextRef('TCK', plan.createdAt, session);
  const row = {
    _id: seedId(`tickets:${plan.n + 1}`),
    ref,
    subject: plan.subject,
    description: plan.description,
    contactId: contact.id,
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
  const refs = contact.name
    ? [{ type: 'CONTACT' as const, id: contact.id, title: contact.name }]
    : [];
  const add = (
    kind: string,
    summary: string,
    at: Date,
    meta: Record<string, string | number> = {},
  ) => writer.add({ kind, subject, refs, summary, meta: { ref, ...meta }, at }, { session });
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
    await add('TICKET_CSAT_RECEIVED', `CSAT ${plan.csat.score} of 5 on ${ref}`, plan.csat.at, {
      score: plan.csat.score,
    });
}

/**
 * 45 demo tickets (5 breaching, 10 closed with CSAT) and the 3-agent routing pool. Idempotent:
 * ticket `_id` = seedId('tickets:<n>'); an existing ticket is left as it is, and its ref and
 * timeline entries are only written on first insert (each ticket in one transaction).
 */
export async function seed(ctx: SeedContext): Promise<void> {
  await TicketRoutingModel.updateOne(
    { _id: ROUTING_ID },
    { $setOnInsert: { agentIds: AGENTS.map((a) => a.id), cursor: 0 } },
    { upsert: true },
  );
  const plans = seedPlan(ctx.now);
  const contacts = await contactsFor(plans.length);
  const writers = AGENTS.map((a) => ctx.timelineAs(a));
  let created = 0;
  for (const plan of plans) {
    if (await TicketModel.exists({ _id: seedId(`tickets:${plan.n + 1}`) })) continue;
    await withTransaction((session) =>
      insert(plan, contacts[plan.n]!, (i) => writers[i]!, session),
    );
    created += 1;
  }
  ctx.log(`  tickets: ${created} created, ${plans.length - created} kept`);
}
