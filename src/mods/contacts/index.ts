import { type AppModule, stubs } from '../../core/module.js';
import type { ContactsPort } from './contacts.port.js';
import { seed } from './seed.js';

export type {
  CompanyFieldTest,
  ContactEmail,
  ContactSegmentFilter,
  ContactsPort,
  SegmentQueryOptions,
} from './contacts.port.js';
export { CONTACT_LIMITS, CONTACT_SOURCES, E164, GENDERS, LIFECYCLES } from './db/contact.model.js';

/**
 * Slice 0 stub: answers the "none" case documented on every ContactsPort method. Wave 4
 * replaces it with the real implementation (service/port.ts) behind the same export.
 */
export const contactsPort: ContactsPort = {
  canRead: async () => false,
  describe: async () => [],
  search: async () => [],
  segmentQuery: async () => ({ total: 0, ids: [] }),
  companyIdsWhere: async () => [],
  emailsFor: async () => [],
  onTimeline: async () => {},
};

// Every root field answers NOT_IMPLEMENTED until wave 4 fills it in (boot needs a resolver each).
export const contactsModule: AppModule = {
  name: 'contacts',
  permissions: ['contacts:read', 'contacts:write'],
  resolvers: {
    Query: stubs(['contacts', 'contact']),
    Mutation: stubs(['createContact', 'updateContact', 'archiveContact', 'setContactCompany']),
  },
  seed,
};
