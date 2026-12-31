import type { LockoutPolicy } from '../../users.port.js';

/** DECISIONS row 11 defaults, used until compose wires security_settings (auth) in. */
export const DEFAULT_LOCKOUT: LockoutPolicy = { threshold: 5, lockMs: 15 * 60 * 1000 };

let source: () => Promise<LockoutPolicy> = async () => DEFAULT_LOCKOUT;

/**
 * security_settings belongs to auth, which users may not import (boundaries). The composition
 * root hands its reader in once at boot: usersPort.useLockoutPolicy(authPort.lockoutPolicy).
 */
export function useLockoutPolicy(next: () => Promise<LockoutPolicy>): void {
  source = next;
}

export const lockoutPolicy = (): Promise<LockoutPolicy> => source();
