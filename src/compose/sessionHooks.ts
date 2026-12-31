import type { SessionHook } from '../core/providers.js';
import { aiPort } from '../mods/ai/index.js';

/**
 * Called by auth when a session ends: sign-out, idle expiry, session epoch bump, lock (ai forget).
 * Frozen in slice 0 (Staff-owned).
 */
export const sessionHooks: readonly SessionHook[] = [aiPort.forget];
