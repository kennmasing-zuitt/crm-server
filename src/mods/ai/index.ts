import type { AppModule } from '../../core/module.js';
import type { AiPort } from './ai.port.js';
import { aiResolvers } from './resolvers/index.js';
import { seed } from './seed.js';
import { forget } from './service/keyStore.js';

export type { AiPort } from './ai.port.js';
export { aiKeyRouter, aiKeyRoutes, type ContextBuilder } from './http/route.js';
export { AI_PROVIDERS, PROVIDERS } from './service/providers.js';

/** The key store's forget, called by auth through src/compose/sessionHooks.ts. */
export const aiPort: AiPort = { forget };

export const aiModule: AppModule = {
  name: 'ai',
  permissions: ['ai:use'],
  resolvers: aiResolvers(),
  seed,
};
