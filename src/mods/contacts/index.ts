import type { AppModule } from '../../core/module.js';
import { companiesPort } from '../companies/index.js';
import type { ContactsPort } from './contacts.port.js';
import { contactsResolvers } from './resolvers/index.js';
import { seed } from './seed.js';
import { canRead, companyIdOf, describe, emailsFor, onTimeline, search } from './service/port.js';
import { segmentQuery } from './service/segment.js';

export type {
  CompanyFieldTest,
  ContactEmail,
  ContactSegmentFilter,
  ContactsPort,
  SegmentQueryOptions,
} from './contacts.port.js';
export { CONTACT_LIMITS, CONTACT_SOURCES, E164, GENDERS, LIFECYCLES } from './db/contact.model.js';

/** ContactsPort: every method that takes a caller applies its contacts:read scope. */
export const contactsPort: ContactsPort = {
  canRead,
  describe,
  search,
  segmentQuery,
  companyIdsWhere: (test) => companiesPort.idsWhere(test),
  emailsFor,
  companyIdOf,
  onTimeline,
};

export const contactsModule: AppModule = {
  name: 'contacts',
  permissions: ['contacts:read', 'contacts:write'],
  resolvers: contactsResolvers,
  seed,
};
