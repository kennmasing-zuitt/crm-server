import type { AuditPort } from '../audit.port.js';
import { AuditEventModel } from '../db/auditEvent.model.js';

export const auditPort: AuditPort = {
  async insert(event) {
    await AuditEventModel.create(event);
  },
};
