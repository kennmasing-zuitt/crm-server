import type { RecordType } from '../core/ports.js';
import type { RecordProvider } from '../core/providers.js';
import { activitiesPort } from '../mods/activities/index.js';
import { companiesPort } from '../mods/companies/index.js';
import { contactsPort } from '../mods/contacts/index.js';
import { dealsPort } from '../mods/deals/index.js';
import { segmentsPort } from '../mods/segments/index.js';
import { ticketsPort } from '../mods/tickets/index.js';

/**
 * RecordType -> the owning module's port (canRead / describe). Behind ctx.records. Written in full
 * in slice 0 once every port exists, then frozen (Staff-owned): no writer adds a line. A type
 * with no provider yet reads as "not readable" and has no title.
 */
export const recordProviders: Partial<Record<RecordType, RecordProvider>> = {
  CONTACT: contactsPort,
  COMPANY: companiesPort,
  DEAL: dealsPort,
  ACTIVITY: activitiesPort,
  TICKET: ticketsPort,
  // CAMPAIGN: campaigns has no port in plan C; a campaign is never a readable timeline link.
  SEGMENT: segmentsPort,
};
