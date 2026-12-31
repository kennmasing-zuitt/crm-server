import { type AppModule, stubs } from '../../core/module.js';
import type { SegmentsPort } from './segments.port.js';
import { seed } from './seed.js';

export type { SegmentEvaluation, SegmentsPort } from './segments.port.js';
export { GROUP_OPS, SEGMENT_FIELDS, SEGMENT_LIMITS, SEGMENT_OPS } from './db/segment.model.js';

/**
 * Slice 0 stub: answers the "none" case documented on every SegmentsPort method. Wave 4
 * replaces it with the real implementation (service/port.ts) behind the same export.
 */
export const segmentsPort: SegmentsPort = {
  canRead: async () => false,
  describe: async () => [],
  evaluate: async () => null,
};

// Every root field answers NOT_IMPLEMENTED until wave 4 fills it in (boot needs a resolver each).
export const segmentsModule: AppModule = {
  name: 'segments',
  permissions: ['segments:read', 'segments:write'],
  resolvers: {
    Query: stubs(['segments', 'segment', 'previewSegment']),
    Mutation: stubs(['createSegment', 'updateSegment', 'deleteSegment']),
  },
  seed,
};
