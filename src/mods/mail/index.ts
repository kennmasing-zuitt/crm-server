import { type AppModule, stubs } from '../../core/module.js';
import type { MailPort } from './mail.port.js';
import { seed } from './seed.js';

export type { MailPort, OutboundMessage } from './mail.port.js';
export { OUTBOX_LIMITS, OUTBOX_SOURCE_KINDS } from './db/outboxMessage.model.js';

/**
 * Slice 0 stub: answers the "none" case documented on every MailPort method. Wave 4
 * replaces it with the real implementation (service/port.ts) behind the same export.
 */
export const mailPort: MailPort = {
  send: async () => [],
};

// Every root field answers NOT_IMPLEMENTED until wave 4 fills it in (boot needs a resolver each).
export const mailModule: AppModule = {
  name: 'mail',
  permissions: ['outbox:read'],
  resolvers: {
    Query: stubs(['outbox']),
  },
  seed,
};
