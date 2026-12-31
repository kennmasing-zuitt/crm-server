import { PERMISSION_KEYS } from './permissions.js';
import { ROLE_KEYS, ROLE_MAP, type RoleKey } from './roleMap.js';
import type { RolesPort } from './roles.port.js';

const SUPER_ADMIN_KEY = 'users:manage-super-admins';

const isRoleKey = (value: unknown): value is RoleKey =>
  typeof value === 'string' && (ROLE_KEYS as readonly string[]).includes(value);

function def(roleKey: string) {
  if (!isRoleKey(roleKey)) throw new Error(`Unknown role key "${roleKey}".`);
  return ROLE_MAP[roleKey];
}

/** A target that only a holder of users:manage-super-admins may touch. */
const isProtected = (roleKey: string) => def(roleKey).permissions.includes(SUPER_ADMIN_KEY);

export const rolesPort: RolesPort = {
  isRoleKey,
  permissionsFor: (roleKey) => [...def(roleKey).permissions],
  labelOf: (roleKey) => def(roleKey).label,
  kindOf: (roleKey) => def(roleKey).kind,
  canManage: (caller, targetRoleKey) =>
    caller.permissions.has(isProtected(targetRoleKey) ? SUPER_ADMIN_KEY : 'users:manage'),
  canAssist: (caller, targetRoleKey) =>
    !isProtected(targetRoleKey) || caller.permissions.has(SUPER_ADMIN_KEY),
};

/** The role catalogue for the admin pages. */
export function roleCatalog() {
  return ROLE_KEYS.map((key) => ({
    key,
    label: ROLE_MAP[key].label,
    kind: ROLE_MAP[key].kind,
    permissions: [...ROLE_MAP[key].permissions],
  }));
}

export { PERMISSION_KEYS };
