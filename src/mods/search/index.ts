import type { AppModule } from '../../core/module.js';
import { search } from './resolvers/search.js';
import type { SearchPort } from './search.port.js';
import { fanOut } from './service/fanOut.js';

export type { SearchPort, SearchProviders } from './search.port.js';
export { SEARCH_MAX_PER_TYPE } from './dto/search.zod.js';

export const searchPort: SearchPort = { fanOut };

export const searchModule: AppModule = {
  name: 'search',
  permissions: [],
  resolvers: { Query: { search } },
  seed: async () => {},
};
