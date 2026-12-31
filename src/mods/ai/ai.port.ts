import type { SessionHook } from '../../core/module.js';

/**
 * What other code may ask of ai. Frozen in slice 0; a change is a Staff PR.
 * The visitor's key lives only in the module's in-memory key store, keyed by session id.
 */
export interface AiPort {
  /**
   * Session hook (src/compose/sessionHooks.ts): drops the session's key from memory. Called on
   * sign-out, idle expiry, session epoch bump and lock. Never throws; an unknown session id is
   * a no-op.
   */
  forget: SessionHook;
}
