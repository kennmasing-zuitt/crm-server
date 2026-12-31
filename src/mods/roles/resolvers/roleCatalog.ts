import type { QueryResolvers } from '../../../generated/graphql.js';
import { roleCatalog as catalog } from '../service.js';

export const roleCatalog: QueryResolvers['roleCatalog'] = () => catalog();
