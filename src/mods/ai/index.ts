import { type AppModule, stubs } from '../../core/module.js';
import type { AiPort } from './ai.port.js';
import { seed } from './seed.js';

export type { AiPort } from './ai.port.js';
export { aiKeyRouter } from './http/route.js';

/**
 * Slice 0 stub: answers the "none" case documented on every AiPort method. Wave 4
 * replaces it with the real implementation (service/port.ts) behind the same export.
 */
export const aiPort: AiPort = {
  forget: () => {},
};

// Every root field answers NOT_IMPLEMENTED until wave 4 fills it in (boot needs a resolver each).
export const aiModule: AppModule = {
  name: 'ai',
  permissions: ['ai:use'],
  resolvers: {
    Query: stubs(['aiStatus']),
    Mutation: stubs(['draftReply', 'summarizeRecord']),
  },
  seed,
};
