import { type AppModule, stubs } from '../../core/module.js';
import type { DealsPort } from './deals.port.js';
import { seed } from './seed.js';

export type { DateRange, DealStats, DealsPort, ForecastRow } from './deals.port.js';
export {
  DEAL_LIMITS,
  DEAL_STAGES,
  LOST_REASONS,
  MAX_CENTAVOS,
  OPEN_STAGES,
  STAGE_PROBABILITY,
  STALE_DAYS,
} from './db/deal.model.js';

/**
 * Slice 0 stub: answers the "none" case documented on every DealsPort method. Wave 4
 * replaces it with the real implementation (service/port.ts) behind the same export.
 */
export const dealsPort: DealsPort = {
  canRead: async () => false,
  describe: async () => [],
  search: async () => [],
  staleFor: async () => [],
  followUpsDue: async () => [],
  forecastRows: async () => [],
  stats: async () => ({ wonRevenue: 0, created: 0, won: 0 }),
  onTimeline: async () => {},
};

// Every root field answers NOT_IMPLEMENTED until wave 4 fills it in (boot needs a resolver each).
export const dealsModule: AppModule = {
  name: 'deals',
  permissions: ['deals:read', 'deals:write', 'deals:reassign', 'forecast:read'],
  resolvers: {
    Query: stubs(['pipeline', 'deal', 'deals']),
    Mutation: stubs([
      'createDeal',
      'updateDeal',
      'moveDeal',
      'setFollowUp',
      'clearFollowUp',
      'reassignDeal',
    ]),
  },
  seed,
};
