import type { AppModule } from '../../core/module.js';
import type { DealsPort } from './deals.port.js';
import * as resolvers from './resolvers/index.js';
import { seed } from './seed.js';
import { forecastRows, stats } from './service/forecast.js';
import { onTimeline } from './service/hook.js';
import { canRead, describe, followUpsDue, search, staleFor } from './service/port.js';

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
/** Weighted value and read-time rules, for modules that show deals (same rounding everywhere). */
export { isFollowUpDue, isStale, nextActivityOf, weightedOf } from './service/rules.js';

/** What other modules may ask of deals (deals.port.ts). Caller-scoped methods apply deals:read. */
export const dealsPort: DealsPort = {
  canRead,
  describe,
  search,
  staleFor: (ctx, limit) => staleFor(ctx, limit),
  followUpsDue: (ctx, limit) => followUpsDue(ctx, limit),
  forecastRows,
  stats,
  onTimeline,
};

export const dealsModule: AppModule = {
  name: 'deals',
  permissions: ['deals:read', 'deals:write', 'deals:reassign', 'forecast:read'],
  resolvers: {
    Query: {
      pipeline: resolvers.pipeline,
      deal: resolvers.deal,
      deals: resolvers.deals,
    },
    Mutation: {
      createDeal: resolvers.createDeal,
      updateDeal: resolvers.updateDeal,
      moveDeal: resolvers.moveDeal,
      setFollowUp: resolvers.setFollowUp,
      clearFollowUp: resolvers.clearFollowUp,
      reassignDeal: resolvers.reassignDeal,
    },
  },
  seed,
};
