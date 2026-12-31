import type { RecordType } from '../core/ports.js';
import type { SearchProvider } from '../core/providers.js';
import { companiesPort } from '../mods/companies/index.js';
import { contactsPort } from '../mods/contacts/index.js';
import { dealsPort } from '../mods/deals/index.js';
import { ticketsPort } from '../mods/tickets/index.js';

/**
 * The search(q) fan-out: one provider per searchable RecordType (contacts, companies, deals,
 * tickets). Each applies its own read key and scope. Frozen in slice 0 (Staff-owned).
 */
export const searchProviders: Partial<Record<RecordType, SearchProvider>> = {
  CONTACT: contactsPort.search,
  COMPANY: companiesPort.search,
  DEAL: dealsPort.search,
  TICKET: ticketsPort.search,
};
