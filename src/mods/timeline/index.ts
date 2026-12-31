import type { AppModule } from '../../core/module.js';
import { timeline } from './resolvers/timeline.js';
import { writerFor } from './service/add.js';
import { latestFor } from './service/read.js';
import type { TimelinePort } from './timeline.port.js';

export type { TimelineKind, TimelinePort } from './timeline.port.js';
export { ACTIVITY_KINDS, isTimelineKind, TIMELINE_KIND_INFO, TIMELINE_KINDS } from './kinds.js';

export const timelinePort: TimelinePort = { writerFor, latestFor };

export const timelineModule: AppModule = {
  name: 'timeline',
  permissions: [],
  resolvers: { Query: { timeline } },
  /** Seeded history is written by each module's seed through SeedContext.timelineAs. */
  seed: async () => {},
};
