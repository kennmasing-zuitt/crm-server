import { type AppModule, stubs } from '../../core/module.js';
import type { ActivitiesPort } from './activities.port.js';
import { seed } from './seed.js';

export type { ActivitiesPort, ActivityStats, ThreadItem } from './activities.port.js';
export { ACTIVITY_KINDS, ACTIVITY_LIMITS, CALL_OUTCOMES, DIRECTIONS } from './db/activity.model.js';

/**
 * Slice 0 stub: answers the "none" case documented on every ActivitiesPort method. Wave 4
 * replaces it with the real implementation (service/port.ts) behind the same export.
 */
export const activitiesPort: ActivitiesPort = {
  canRead: async () => false,
  describe: async () => [],
  threadFor: async () => [],
  stats: async () => ({ logged: 0 }),
};

// Every root field answers NOT_IMPLEMENTED until wave 4 fills it in (boot needs a resolver each).
export const activitiesModule: AppModule = {
  name: 'activities',
  permissions: ['activities:read', 'activities:write'],
  resolvers: {
    Query: stubs(['activities', 'myTasks', 'myDay']),
    Mutation: stubs(['logActivity', 'updateActivity', 'completeTask']),
  },
  seed,
};
