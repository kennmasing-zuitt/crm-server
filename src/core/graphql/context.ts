export type SessionStage = 'PASSWORD_CHANGE' | 'TOTP_ENROLMENT' | 'TOTP_CHALLENGE' | 'FULL';
export type AuditCategory = 'AUTH' | 'ACCOUNT';
export type AuditOutcome = 'SUCCESS' | 'DENIED' | 'FAILURE';
export type AuditTargetType = 'USER';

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
  /** Appends one audit event. Rejects when the write fails; callers must not swallow that. */
  audit: (event: AuditInput) => Promise<void>;
  setSessionCookie: (token: string) => void;
  clearSessionCookie: () => void;
}
