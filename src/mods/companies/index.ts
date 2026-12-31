import { type AppModule, stubs } from '../../core/module.js';
import type { CompaniesPort } from './companies.port.js';
import { seed } from './seed.js';

export type { CompaniesPort, CompanyFieldTest } from './companies.port.js';
export { COMPANY_LIMITS, COMPANY_SIZES, companyNameNorm, INDUSTRIES } from './db/company.model.js';

/**
 * Slice 0 stub: answers the "none" case documented on every CompaniesPort method. Wave 4
 * replaces it with the real implementation (service/port.ts) behind the same export.
 */
export const companiesPort: CompaniesPort = {
  canRead: async () => false,
  describe: async () => [],
  search: async () => [],
  idsWhere: async () => [],
  onTimeline: async () => {},
};

// Every root field answers NOT_IMPLEMENTED until wave 4 fills it in (boot needs a resolver each).
export const companiesModule: AppModule = {
  name: 'companies',
  permissions: ['companies:read', 'companies:write'],
  resolvers: {
    Query: stubs(['companies', 'company']),
    Mutation: stubs(['createCompany', 'updateCompany', 'archiveCompany']),
  },
  seed,
};
