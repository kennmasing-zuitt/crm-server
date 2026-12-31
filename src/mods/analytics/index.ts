import type { AppModule } from '../../core/module.js';
import { analyticsResolvers } from './resolvers/index.js';
import { seed } from './seed.js';

export type { AnalyticsPort } from './analytics.port.js';
export { forecastOf, type ForecastTotals } from './service/forecastOf.js';

export const analyticsModule: AppModule = {
  name: 'analytics',
  permissions: ['forecast:read', 'analytics:read'],
  resolvers: analyticsResolvers(),
  seed,
};
