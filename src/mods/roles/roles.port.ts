import type { PermissionKey } from './permissions.js';
import type { RoleKey, RoleKind } from './roleMap.js';

export type { PermissionKey, RoleKey, RoleKind };

/** The caller as role checks need it: the permission keys of its session. */
export interface Caller {
  permissions: ReadonlySet<string>;
}

/** What other modules may ask about roles. Role logic lives only in this module (eslint). */
export interface RolesPort {
  isRoleKey(value: unknown): value is RoleKey;
  permissionsFor(roleKey: string): PermissionKey[];
  labelOf(roleKey: string): string;
  kindOf(roleKey: string): RoleKind;
  /**
   * May the caller create or change an account of the target role? A Super Admin target needs
   * users:manage-super-admins; every other target needs users:manage.
   */
  canManage(caller: Caller, targetRoleKey: string): boolean;
  /**
   * Unlock and reset-authenticator on the target role, beyond the field's own key: a Super Admin
   * target needs users:manage-super-admins; every other target passes.
   */
  canAssist(caller: Caller, targetRoleKey: string): boolean;
}
