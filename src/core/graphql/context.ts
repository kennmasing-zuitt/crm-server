import type { RecordAccess, Scope, SearchFanOut, TimelineWriter } from '../ports.js';

export type SessionStage = 'PASSWORD_CHANGE' | 'TOTP_ENROLMENT' | 'TOTP_CHALLENGE' | 'FULL';
export type AuditCategory = 'AUTH' | 'ACCOUNT' | 'SECURITY';
export type AuditOutcome = 'SUCCESS' | 'DENIED' | 'FAILURE';
/** Why a DENIED event was refused (graft 7): no key, out of scope, or the rank rule. */
export type DenyReason = 'PERMISSION' | 'SCOPE' | 'RANK';
export type AuditTargetType = 'USER' | 'SETTINGS' | 'RECORD';

export interface PersonNameData {
  given: string;
  middle?: string | null;
  family: string;
  suffix?: string | null;
}

/** A signed-in person as the request sees them. */
export interface Principal {
  id: string;
  email: string;
  roleKey: string;
  name: PersonNameData;
  /** Sales roles only (users.team); null for every other role. */
  team: string | null;
  lastSignInAt: Date | null;
}

export interface SessionInfo {
  id: string;
  userId: string;
  stage: SessionStage;
}

/** What a caller of ctx.audit supplies; the sink adds who, when, where and the request id. */
export interface AuditInput {
  /** '<module>.<verb>', e.g. 'users.view'. Category and target type default from the module. */
  action: string;
  outcome: AuditOutcome;
  category?: AuditCategory;
  targetType?: AuditTargetType;
  targetId?: string;
  /** List reads: at most 50 ids are stored. */
  targetIds?: string[];
  /** Required with outcome DENIED (graft 7). */
  reason?: DenyReason;
  /** Ids, counts, changed field names. Never free text, passwords or codes. */
  meta?: Record<string, unknown>;
  /** Only when the person is known but not ctx.principal (sign-in before the session is FULL). */
  actor?: { id: string; name: string; roleKey: string };
}

export interface RequestContext {
  requestId: string;
  ip: string;
  userAgent: string;
  /** The session behind the cookie, at any stage. Null when signed out. */
  session: SessionInfo | null;
  /** The signed-in person. Set only when the session is FULL. */
  principal: Principal | null;
  /** Permission keys of the principal's role. Empty unless the session is FULL. */
  permissions: ReadonlySet<string>;
  /** The same keys with their scope (permission table). Empty unless the session is FULL. */
  scopes: ReadonlyMap<string, Scope>;
  /** Ids of the active accounts on the principal's team (principal included); memoised per request. */
  teamMemberIds: () => Promise<string[]>;
  /** The only way to write a timeline entry (inside the caller's transaction). */
  timeline: TimelineWriter;
  /**
   * The system writer for a public, signed-out action (CSAT answer): the actor is CUSTOMER_ACTOR
   * ("Customer", no account id), whoever is signed in. Never use it for a signed-in action.
   */
  customerTimeline: TimelineWriter;
  /** Read checks and titles for any record type, through each module's port. */
  records: RecordAccess;
  /** search(q): every provider, each under its own read key and scope. */
  search: SearchFanOut;
  /** Appends one audit event. Rejects when the write fails; callers must not swallow that. */
  audit: (event: AuditInput) => Promise<void>;
  setSessionCookie: (token: string) => void;
  clearSessionCookie: () => void;
}

/**
 * The request as module ports see it: no HTTP plumbing. Ports take this, so a port can be called
 * from a resolver (pass ctx) or from another port with the same caller.
 */
export type PortCaller = Pick<
  RequestContext,
  'requestId' | 'principal' | 'permissions' | 'scopes' | 'teamMemberIds' | 'audit' | 'records'
>;
