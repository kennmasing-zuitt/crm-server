import type { PortCaller } from '../../../core/graphql/context.js';
import type { MyDay } from '../../../generated/graphql.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { manilaDate } from '../../../shared/time/manila.js';
import { type DealsPort, dealsPort } from '../../deals/index.js';
import { type TicketsPort, ticketsPort } from '../../tickets/index.js';
import { ActivityModel } from '../db/activity.model.js';
import { type ActivityRow, presentAll } from './present.js';
import { has, toObjectIds } from './scope.js';

/** Each My day list holds at most this many rows (SDL). */
export const MY_DAY_LIMIT = 50;

export interface MyDayDeps {
  deals: Pick<DealsPort, 'staleFor' | 'followUpsDue'>;
  tickets: Pick<TicketsPort, 'breachingFor'>;
}

export const defaultMyDayDeps: MyDayDeps = { deals: dealsPort, tickets: ticketsPort };

async function openTasks(ctx: PortCaller, dueOn: Record<string, string>) {
  const me = requirePrincipal(ctx);
  if (!has(ctx, 'activities:read')) return [];
  const rows = await ActivityModel.find({
    kind: 'TASK',
    assigneeId: toObjectIds([me.id])[0],
    doneAt: null,
    dueOn,
  })
    .sort({ dueOn: 1, _id: 1 })
    .limit(MY_DAY_LIMIT)
    .lean<ActivityRow[]>();
  return presentAll(ctx, rows);
}

/**
 * myDay (Manila today): my open tasks due today and overdue (activities:read), stale deals and
 * due follow-ups (dealsPort, deals:read scope), SLA-risk tickets (ticketsPort, tickets:read
 * scope). Other modules are reached only through their ports, and each port answers [] without
 * its key, so every part degrades on its own.
 */
export async function myDay(
  ctx: PortCaller,
  deps: MyDayDeps = defaultMyDayDeps,
  now = new Date(),
): Promise<MyDay> {
  const today = manilaDate(now);
  const [tasksDue, overdue, staleDeals, followUps, breachingTickets] = await Promise.all([
    openTasks(ctx, { $eq: today }),
    openTasks(ctx, { $lt: today }),
    deps.deals.staleFor(ctx, MY_DAY_LIMIT),
    deps.deals.followUpsDue(ctx, MY_DAY_LIMIT),
    deps.tickets.breachingFor(ctx, MY_DAY_LIMIT),
  ]);
  return { tasksDue, overdue, staleDeals, followUps, breachingTickets };
}
