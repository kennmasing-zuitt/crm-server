import type { AppModule } from '../../core/module.js';
import { mailAdapter } from './adapter.js';
import type { MailPort } from './mail.port.js';
import { outbox } from './resolvers/outbox.js';
import { seed } from './seed.js';

export type { MailPort, OutboundMessage } from './mail.port.js';
export { OUTBOX_LIMITS, OUTBOX_SOURCE_KINDS } from './db/outboxMessage.model.js';

/** The mail port: the stub adapter stores every message HELD and never sends (DECISIONS 5). */
export const mailPort: MailPort = mailAdapter;

export const mailModule: AppModule = {
  name: 'mail',
  permissions: ['outbox:read'],
  resolvers: { Query: { outbox } },
  seed,
};
