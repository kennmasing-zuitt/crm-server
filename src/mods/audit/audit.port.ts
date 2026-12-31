import type {
  AuditCategory,
  AuditOutcome,
  AuditTargetType,
  DenyReason,
} from '../../core/graphql/context.js';
import type { RoleKey } from '../roles/index.js';

/** One complete audit event, as stored. Built by the sink in src/compose from ctx + AuditInput. */
export interface AuditRecordInput {
  at: Date;
  category: AuditCategory;
  action: string;
  outcome: AuditOutcome;
  /** Set exactly when outcome is DENIED. */
  reason?: DenyReason;
  actorId?: string;
  actorName?: string;
  actorRoleKey?: RoleKey;
  targetType?: AuditTargetType;
  targetId?: string;
  targetIds?: string[];
  ip?: string;
  userAgent?: string;
  requestId?: string;
  meta?: Record<string, unknown>;
}

export interface AuditRecord extends AuditRecordInput {
  id: string;
}

/**
 * What other code may ask of the audit module. No module imports audit to write: the request
 * context carries ctx.audit(event). Frozen in slice 0; a change is a Staff PR.
 */
export interface AuditPort {
  /** Appends one event. Rejects when the write fails (the guard then fails the call). */
  insert(event: AuditRecordInput): Promise<void>;
}
