import type { AppModule } from '../../core/module.js';
import { auditEvents } from './resolvers/auditEvents.js';
import { myAccountActivity } from './resolvers/myAccountActivity.js';
import { securityAuditEvents } from './resolvers/securityAuditEvents.js';
import { seed } from './seed.js';

export type { AuditPort, AuditRecord, AuditRecordInput } from './audit.port.js';
export { toAuditEventDto } from './dto/event.map.js';
export { auditPort } from './service/port.js';

export const auditModule: AppModule = {
  name: 'audit',
  permissions: ['audit:read', 'audit:read-security'],
  resolvers: {
    Query: { auditEvents, securityAuditEvents, myAccountActivity },
  },
  seed,
};
