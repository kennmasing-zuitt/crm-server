import type { TimelineHook } from '../core/providers.js';
import { companiesPort } from '../mods/companies/index.js';
import { contactsPort } from '../mods/contacts/index.js';
import { dealsPort } from '../mods/deals/index.js';
import { ticketsPort } from '../mods/tickets/index.js';

/**
 * Called after every timeline insert, inside the writer's transaction, in this order (deals,
 * tickets, contacts, companies onTimeline keep lastActivityAt current). Frozen in slice 0 (Staff-owned).
 */
export const timelineHooks: readonly TimelineHook[] = [
  dealsPort.onTimeline,
  ticketsPort.onTimeline,
  contactsPort.onTimeline,
  companiesPort.onTimeline,
];
