import { env } from '../../../core/config/env.js';
import type { TimelineActor, TimelineWriter } from '../../../core/module.js';
import { contactsPort, type ContactsPort } from '../../contacts/index.js';
import { mailPort, type MailPort } from '../../mail/index.js';
import { rolesPort } from '../../roles/index.js';
import { usersPort, type UsersPort } from '../../users/index.js';

/**
 * Everything the tickets services need from other modules, as one object: services take
 * `deps = ticketDeps` and unit tests pass fakes (plan C section 8, "fake ports").
 */
export interface TicketDeps {
  users: Pick<UsersPort, 'describe' | 'refsOf' | 'refOf'>;
  /** CSAT recipients (not caller-scoped): the contact's email and display name. */
  contacts: Pick<ContactsPort, 'emailsFor'>;
  mail: MailPort;
  /** Absolute origin of the client, for the /csat/<token> link (env.APP_ORIGIN). */
  appOrigin: () => string;
  /** Roles that may sit in the routing pool and be assigned (Support Agent). */
  agentRoles: () => readonly string[];
  /**
   * The contact's company, so a new ticket links it when the input names none. No contacts port
   * method answers this yet (Requests for Staff 1): until then the ticket keeps input.companyId.
   */
  contactCompany: (contactId: string) => Promise<string | null>;
  /**
   * A timeline writer for a public (signed-out) action such as a CSAT answer. ctx.timeline needs a
   * signed-in person and no port offers another writer yet (Requests for Staff 2): null until then.
   */
  publicTimeline: (actor: TimelineActor) => TimelineWriter | null;
  now: () => Date;
}

export const ticketDeps: TicketDeps = {
  users: usersPort,
  contacts: contactsPort,
  mail: mailPort,
  appOrigin: () => env.APP_ORIGIN,
  agentRoles: () => rolesPort.agentRoles(),
  contactCompany: async () => null,
  publicTimeline: () => null,
  now: () => new Date(),
};
