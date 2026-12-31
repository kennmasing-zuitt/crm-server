import type { Scope } from '../../core/ports.js';
import { contactFieldRules } from './fieldRules.js';
import type { RolesPort } from './roles.port.js';
import {
  type PermissionKey,
  PERMISSIONS,
  ROLE_KEYS,
  ROLES,
  type RoleKey,
  type ScopeLetter,
  scopesOf,
} from './table.js';

const PEER_KEY = 'users:manage-admins';
const SCOPE_OF: Record<ScopeLetter, Scope> = { A: 'ALL', T: 'TEAM', O: 'OWN' };

const isRoleKey = (value: unknown): value is RoleKey =>
  typeof value === 'string' && (ROLE_KEYS as readonly string[]).includes(value);

function def(roleKey: string) {
  if (!isRoleKey(roleKey)) throw new Error(`Unknown role key "${roleKey}".`);
  return ROLES[roleKey];
}

function scopesFor(roleKey: string): Map<string, Scope> {
  def(roleKey);
  const out = new Map<string, Scope>();
  for (const [key, letter] of scopesOf(roleKey as RoleKey)) out.set(key, SCOPE_OF[letter]);
  return out;
}

export const rolesPort: RolesPort = {
  contactFieldRules,
  isRoleKey,
  permissionsFor: (roleKey) => [...scopesFor(roleKey).keys()] as PermissionKey[],
  scopesFor,
  holds: (roleKey, key) => scopesFor(roleKey).has(key),
  scopeOf: (caller, key) => caller.scopes.get(key) ?? null,
  labelOf: (roleKey) => def(roleKey).label,
  kindOf: (roleKey) => def(roleKey).kind,
  rankOf: (roleKey) => def(roleKey).rank,
  hasTeam: (roleKey) => def(roleKey).hasTeam,
  teamRoles: () => ROLE_KEYS.filter((key) => ROLES[key].hasTeam),
  agentRoles: () => ROLE_KEYS.filter((key) => ROLES[key].isAgent),
  topRole: () => ROLE_KEYS.reduce((top, key) => (ROLES[key].rank > ROLES[top].rank ? key : top)),
  homeOf: (roleKey) => def(roleKey).home,
  canManage(caller, targetRoleKey) {
    const actorRole = caller.principal?.roleKey;
    if (!actorRole || !isRoleKey(actorRole)) return false;
    const mine = def(actorRole).rank;
    const theirs = def(targetRoleKey).rank;
    if (mine > theirs) return true;
    return mine === theirs && mine > 0 && caller.permissions.has(PEER_KEY);
  },
};

/** The role catalogue for the admin pages. */
export function roleCatalog() {
  return ROLE_KEYS.map((key) => ({
    key,
    label: ROLES[key].label,
    kind: ROLES[key].kind,
    rank: ROLES[key].rank,
    home: ROLES[key].home,
    permissions: rolesPort.permissionsFor(key),
  }));
}

export { PERMISSIONS };
