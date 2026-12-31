import type { AppModule } from '../../core/module.js';
import type { ActivitiesPort } from './activities.port.js';
import { activitiesResolvers } from './resolvers/index.js';
import { seed } from './seed.js';
import { activitiesPortImpl } from './service/port.js';

export type { ActivitiesPort, ActivityStats, ThreadItem } from './activities.port.js';
export { ACTIVITY_KINDS, ACTIVITY_LIMITS, CALL_OUTCOMES, DIRECTIONS } from './db/activity.model.js';

/** Activities port: record provider (canRead/describe), AI thread, trend counts. */
export const activitiesPort: ActivitiesPort = activitiesPortImpl;

export const activitiesModule: AppModule = {
  name: 'activities',
  permissions: ['activities:read', 'activities:write'],
  resolvers: activitiesResolvers,
  seed,
};
