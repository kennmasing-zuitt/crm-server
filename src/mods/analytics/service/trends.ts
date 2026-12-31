import { z } from 'zod';

import type { TrendMetric } from '../../../generated/graphql.js';
import { manilaDate } from '../../../shared/time/manila.js';
import { dateOnly } from '../../../shared/validation/fields.js';
import { parse } from '../../../shared/validation/parse.js';
import type { ActivitiesPort } from '../../activities/index.js';
import type { DateRange, DealsPort } from '../../deals/index.js';
import type { TicketsPort } from '../../tickets/index.js';
import { periodOf, previousOf } from './periods.js';

const TrendsArgs = z.object({
  period: z.enum(['WEEK', 'MONTH', 'QUARTER']),
  on: z.preprocess((v) => v ?? undefined, dateOnly.optional()),
});

export interface TrendPorts {
  deals: Pick<DealsPort, 'stats'>;
  activities: Pick<ActivitiesPort, 'stats'>;
  tickets: Pick<TicketsPort, 'stats'>;
}

type Values = Record<TrendMetric, number | null>;

/** Rounded half away from zero to `digits` decimals. */
export function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return (Math.sign(value) * Math.round(Math.abs(value) * factor)) / factor;
}

/** (current - previous) / previous × 100 to one decimal; null when either is null or previous 0. */
export function deltaPct(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return roundTo(((current - previous) / previous) * 100, 1);
}

/** Every metric for one range, company-wide (analytics:read is A for every holder). */
async function valuesFor(ports: TrendPorts, range: DateRange): Promise<Values> {
  const [deals, activities, tickets] = await Promise.all([
    ports.deals.stats(range),
    ports.activities.stats(range),
    ports.tickets.stats(range),
  ]);
  return {
    WON_REVENUE: deals.wonRevenue,
    DEALS_CREATED: deals.created,
    DEALS_WON: deals.won,
    ACTIVITIES_LOGGED: activities.logged,
    TICKETS_OPENED: tickets.opened,
    SLA_MET_RATE: tickets.slaDue ? roundTo((tickets.slaMet / tickets.slaDue) * 100, 1) : null,
    CSAT_AVG: tickets.csatCount ? roundTo(tickets.csatSum / tickets.csatCount, 2) : null,
  };
}

/** Enum order of TrendMetric (analytics.graphql). */
export const TREND_METRICS: readonly TrendMetric[] = [
  'WON_REVENUE',
  'DEALS_CREATED',
  'DEALS_WON',
  'ACTIVITIES_LOGGED',
  'TICKETS_OPENED',
  'SLA_MET_RATE',
  'CSAT_AVG',
];

/**
 * trends(period, on): the calendar period containing `on` (default today, Manila) against the
 * period of the same kind before it. deltaPct uses the displayed (rounded) values, so the client
 * can show current, previous and delta that agree with each other.
 */
export async function trends(args: unknown, ports: TrendPorts) {
  const input = parse(TrendsArgs, args);
  const current = periodOf(input.period, input.on ?? manilaDate());
  const previous = previousOf(input.period, current);
  const [now, before] = await Promise.all([
    valuesFor(ports, { start: current.start, end: current.end }),
    valuesFor(ports, { start: previous.start, end: previous.end }),
  ]);
  return {
    period: input.period,
    start: current.start,
    end: current.end,
    previousStart: previous.start,
    previousEnd: previous.end,
    metrics: TREND_METRICS.map((metric) => ({
      metric,
      current: now[metric],
      previous: before[metric],
      deltaPct: deltaPct(now[metric], before[metric]),
    })),
  };
}
