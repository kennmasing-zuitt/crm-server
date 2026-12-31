import type { Principal, SessionInfo } from '../../core/graphql/context.js';

/** Who a request is, worked out from its session cookie. Becomes part of the RequestContext. */
export interface RequestIdentity {
  session: SessionInfo | null;
  principal: Principal | null;
  permissions: ReadonlySet<string>;
}

/** No module imports auth. Only the composition root (src/compose) uses this port. */
export interface AuthPort {
  /**
   * Resolves the cookie value to an identity: checks the hash, absolute and idle expiry, the
   * user's status and session epoch.
   */
  resolveRequest(token: string | undefined): Promise<RequestIdentity>;
}
