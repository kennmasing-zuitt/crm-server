import { type ClientSession, Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import type { TicketRouting } from '../../../generated/graphql.js';
import { withTransaction } from '../../../core/db/transaction.js';
import { ROUTING_ID, TicketRoutingModel } from '../db/ticketRouting.model.js';
import { type TicketDeps, ticketDeps } from './deps.js';

type Users = Pick<TicketDeps, 'users' | 'agentRoles'>;

/** Active accounts of an agent role among the ids, in input order. */
async function eligible(ids: readonly string[], deps: Users) {
  const roles = deps.agentRoles();
  const people = await deps.users.describe(ids);
  return people.filter((p) => p.status === 'ACTIVE' && roles.includes(p.roleKey));
}

/** AGENT_NOT_ELIGIBLE unless every id is an active Support Agent. */
export async function requireAgents(ids: readonly string[], deps: Users = ticketDeps) {
  const ok = await eligible(ids, deps);
  if (ok.length !== new Set(ids).size) {
    throw new AppError('AGENT_NOT_ELIGIBLE', 'Choose active support agents only.');
  }
  return ok;
}

/**
 * Round robin (plan C section 6, SYNTHESIS 19): $inc the cursor, take agentIds[(cursor-1) % n],
 * and skip disabled agents (at most n tries). The skipped places are added to the cursor so the
 * next ticket starts after the agent just chosen. null for an empty pool or no active agent.
 * Inside the caller's transaction: two tickets opened at once conflict on the pool document and
 * the driver retries one of them, so each gets its own turn.
 */
export async function nextAgent(session: ClientSession, deps: Users = ticketDeps) {
  const pool = await TicketRoutingModel.findOneAndUpdate(
    { _id: ROUTING_ID },
    { $inc: { cursor: 1 } },
    { returnDocument: 'after', session },
  ).lean();
  const ids = (pool?.agentIds ?? []).map(String);
  if (!pool || !ids.length) return null;
  const active = new Set((await eligible(ids, deps)).map((p) => p.id));
  for (let step = 0; step < ids.length; step += 1) {
    const id = ids[(pool.cursor - 1 + step) % ids.length]!;
    if (!active.has(id)) continue;
    if (step > 0) {
      await TicketRoutingModel.updateOne(
        { _id: ROUTING_ID },
        { $inc: { cursor: step } },
        { session },
      );
    }
    return id;
  }
  return null;
}

/** ticketRouting: the pool in rotation order, every account as it is now (disabled included). */
export async function getRouting(deps: TicketDeps = ticketDeps): Promise<TicketRouting> {
  const pool = await TicketRoutingModel.findById(ROUTING_ID).lean();
  const ids = (pool?.agentIds ?? []).map(String);
  const people = await deps.users.describe(ids);
  return {
    agents: people.map((p) => ({ id: p.id, name: p.name, roleKey: p.roleKey, team: p.team })),
  };
}

/** setRoutingPool: replaces the rotation; the cursor restarts at the first agent. */
export async function setRoutingPool(
  agentIds: readonly string[],
  deps: TicketDeps = ticketDeps,
): Promise<TicketRouting> {
  await requireAgents(agentIds, deps);
  await withTransaction(async (session) => {
    await TicketRoutingModel.updateOne(
      { _id: ROUTING_ID },
      { $set: { agentIds: agentIds.map((id) => new Types.ObjectId(id)), cursor: 0 } },
      { upsert: true, runValidators: true, session },
    );
  });
  return getRouting(deps);
}
