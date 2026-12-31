import type { Scope } from '../../core/ports.js';
import type { ContactFieldRules, PermissionKey, RoleKey, RoleKind } from './table.js';

export type { PermissionKey, RoleKey, RoleKind };

/** The caller as role checks need it. A RequestContext satisfies it. */
export interface Caller {
  principal: { roleKey: string } | null;
  permissions: ReadonlySet<string>;
}

/** What other modules may ask about roles. Role logic lives only in this module (eslint). */
export interface RolesPort {
  /** Contact PII presentation; never a substitute for permission and record-scope checks. */
  contactFieldRules(caller: Caller): ContactFieldRules;
  isRoleKey(value: unknown): value is RoleKey;
  /** Keys the role holds. Throws for an unknown role key (never a default). */
  permissionsFor(roleKey: string): PermissionKey[];
  /** The same keys with their scope (ALL / TEAM / OWN). */
  scopesFor(roleKey: string): Map<string, Scope>;
  /** Plan C section 1 port: does the role hold the key at any scope? */
  holds(roleKey: string, key: string): boolean;
  /** Plan C section 1 port: the caller's scope for the key, or null without it. */
  scopeOf(caller: { scopes: ReadonlyMap<string, Scope> }, key: string): Scope | null;
  labelOf(roleKey: string): string;
  kindOf(roleKey: string): RoleKind;
  /** SA 3, RA 2, SP 1, every user-kind role 0 (graft 3). */
  rankOf(roleKey: string): number;
  /** Sales roles carry a team. */
  hasTeam(roleKey: string): boolean;
  /** Sales roles (deal owners). */
  teamRoles(): RoleKey[];
  /** The highest-ranked role (Super Admin): bootstrap and the operator script create it. */
  topRole(): RoleKey;
  /** Ticket agent roles (round-robin pool). */
  agentRoles(): RoleKey[];
  homeOf(roleKey: string): string;
  /**
   * Rank rule (graft 3, DECISIONS row 13): the caller may act on an account of `targetRoleKey`, or
   * give an account that role, only when the caller's rank is strictly higher; an equal rank needs
   * users:manage-admins (Super Admin acting on another Super Admin). Self and the last active
   * Super Admin are refused by the users service (CANNOT_MODIFY_SELF, LAST_SUPER_ADMIN).
   */
  canManage(caller: Caller, targetRoleKey: string): boolean;
}
