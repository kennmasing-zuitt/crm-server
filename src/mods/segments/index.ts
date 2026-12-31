import type { AppModule } from '../../core/module.js';
import { segmentsMutation, segmentsQuery } from './resolvers/index.js';
import { refreshCounts, seed } from './seed.js';
import { canRead, describe } from './service/port.js';
import { evaluate } from './service/read.js';
import type { SegmentsPort } from './segments.port.js';

export type { SegmentEvaluation, SegmentsPort } from './segments.port.js';
export { GROUP_OPS, SEGMENT_FIELDS, SEGMENT_LIMITS, SEGMENT_OPS } from './db/segment.model.js';
export { useSegmentUsage } from './service/deps.js';

/** The real SegmentsPort (plan C section 1, DECISIONS 16). */
export const segmentsPort: SegmentsPort = {
  canRead,
  describe,
  evaluate: (segmentId, options) => evaluate(segmentId, options),
};

export const segmentsModule: AppModule = {
  name: 'segments',
  permissions: ['segments:read', 'segments:write'],
  resolvers: { Query: segmentsQuery, Mutation: segmentsMutation },
  seed,
  afterSeed: refreshCounts,
};
