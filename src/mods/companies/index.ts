import type { AppModule } from '../../core/module.js';
import type { CompaniesPort } from './companies.port.js';
import { companiesResolvers } from './resolvers/index.js';
import { seed } from './seed.js';
import { canRead, describe, idsWhere, onTimeline, search } from './service/port.js';

export type { CompaniesPort, CompanyFieldTest } from './companies.port.js';
export { COMPANY_LIMITS, COMPANY_SIZES, companyNameNorm, INDUSTRIES } from './db/company.model.js';
// Shared with contacts (the same writer owns both modules; boundaries allow contacts -> companies).
export { afterFilter, decodeCursor, encodeCursor, NAME_COLLATION } from './service/cursor.js';
export { LIST_SORTS, type ListSort, listOrder } from './service/listSort.js';
export { assertOwnerEligible, ownerRefs } from './service/owner.js';
export { foldText, prefixClauses, queryWords, uniqueTokens, wordTokens } from './service/text.js';
export { CUSTOMER_TOUCH_KINDS } from './service/touch.js';
export { seedOwner } from './seed.js';
export { SEED_COMPANIES, type SeedCompany } from './seed/companies.js';

/** CompaniesPort: every method applies the caller's companies:read scope where it takes one. */
export const companiesPort: CompaniesPort = { canRead, describe, search, idsWhere, onTimeline };

export const companiesModule: AppModule = {
  name: 'companies',
  permissions: ['companies:read', 'companies:write'],
  resolvers: companiesResolvers,
  seed,
};
