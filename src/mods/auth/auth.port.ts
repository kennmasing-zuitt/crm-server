import type { Principal, SessionInfo } from '../../core/graphql/context.js';
import type { Scope } from '../../core/ports.js';
import type { SessionHook } from '../../core/providers.js';
import type { LockoutPolicy } from '../users/index.js';

/** Who a request is, worked out from its session cookie. Becomes part of the RequestContext. */
export interface RequestIdentity {
  session: SessionInfo | null;
  principal: Principal | null;
  permissions: ReadonlySet<string>;
  scopes: ReadonlyMap<string, Scope>;
}

/** No module imports auth. Only the composition root (src/compose) uses this port. */
export interface AuthPort {
  /**
   * Resolves the cookie value to an identity: checks the hash, absolute and idle expiry, the
   * user's status and session epoch.
   */
  resolveRequest(token: string | undefined): Promise<RequestIdentity>;
  /** Plan C port: deletes every session of the user and runs the session hooks for each. */
  endSessions(userId: string): Promise<void>;
  /** Called once by src/compose/graph.ts with src/compose/sessionHooks.ts. */
  useSessionHooks(hooks: readonly SessionHook[]): void;
  /** The lockout policy from security_settings (handed to users at boot). */
  lockoutPolicy(): Promise<LockoutPolicy>;
}
