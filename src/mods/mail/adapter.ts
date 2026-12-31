import { stubAdapter } from './adapters/stub.js';
import type { MailPort } from './mail.port.js';

/** The mail adapter in use. There is no env switch: the stub is the only adapter (DECISIONS 5). */
export const mailAdapter: MailPort = stubAdapter;
