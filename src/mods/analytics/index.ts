import { type AppModule, stubs } from '../../core/module.js';
import { seed } from './seed.js';

export type { AnalyticsPort } from './analytics.port.js';

// Every root field answers NOT_IMPLEMENTED until wave 4 fills it in (boot needs a resolver each).
export const analyticsModule: AppModule = {
  name: 'analytics',
  permissions: ['forecast:read', 'analytics:read'],
  resolvers: {
    Query: stubs(['forecast', 'trends']),
  },
  seed,
};
