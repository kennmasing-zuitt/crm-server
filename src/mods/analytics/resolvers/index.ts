import type { QueryResolvers } from '../../../generated/graphql.js';
import { activitiesPort } from '../../activities/index.js';
import { type DealsPort, dealsPort } from '../../deals/index.js';
import { ticketsPort } from '../../tickets/index.js';
import { forecast } from '../service/forecast.js';
import { type TrendPorts, trends } from '../service/trends.js';

export interface AnalyticsPorts extends TrendPorts {
  deals: Pick<DealsPort, 'forecastRows' | 'stats'>;
}

const realPorts: AnalyticsPorts = {
  deals: dealsPort,
  activities: activitiesPort,
  tickets: ticketsPort,
};

/** Root resolvers over the given ports (tests pass fakes; the module uses the real ones). */
export function analyticsResolvers(ports: AnalyticsPorts = realPorts) {
  const query: Pick<QueryResolvers, 'forecast' | 'trends'> = {
    forecast: (_parent, args, ctx) => forecast(ctx, args, ports.deals),
    trends: (_parent, args) => trends(args, ports),
  };
  return { Query: query };
}
