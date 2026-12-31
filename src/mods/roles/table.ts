/**
 * THE permission table (plan C section 4, DECISIONS rows 11-13, SYNTHESIS graft 3). Server guards,
 * services (scope), contract/permissions.json (client can(), nav, routes) and the role x root-field
 * matrix test all read this one file. Staff-owned after slice 0.
 *
 * This file imports nothing, so scripts/compose-schema.mjs can load it with Node's type stripping
 * and export it to contract/permissions.json.
 *
 * Scope letters: A = all records, T = records owned by members of my team (me included),
 * O = my own records (owner, or assignee for tickets and tasks), '-' = no access.
 */

export const ROLE_KEYS = [
  'SUPER_ADMIN',
  'REGULAR_ADMIN',
  'SUPPORT_ADMIN',
  'SALES_MANAGER',
  'SALES_REP',
  'MARKETING',
  'SUPPORT_AGENT',
  'VIEWER',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];
export type RoleKind = 'ADMIN' | 'USER';
export type ScopeLetter = 'A' | 'T' | 'O';

export interface RoleDef {
  label: string;
  kind: RoleKind;
  /** Rank rule (graft 3): act on a target or assign a role only when strictly below your rank. */
  rank: number;
  /** Client route a signed-in person lands on. */
  home: string;
  /** Only sales roles carry a team (users.team); they are the deal owners. */
  hasTeam: boolean;
  /** Ticket agents: the round-robin pool and ticket assignees. */
  isAgent: boolean;
}

export const ROLES: Record<RoleKey, RoleDef> = {
  SUPER_ADMIN: {
    label: 'Super Admin',
    kind: 'ADMIN',
    rank: 3,
    home: '/admin/accounts',
    hasTeam: false,
    isAgent: false,
  },
  REGULAR_ADMIN: {
    label: 'Regular Admin',
    kind: 'ADMIN',
    rank: 2,
    home: '/admin/accounts',
    hasTeam: false,
    isAgent: false,
  },
  SUPPORT_ADMIN: {
    label: 'Support Admin',
    kind: 'ADMIN',
    rank: 1,
    home: '/admin/accounts',
    hasTeam: false,
    isAgent: false,
  },
  SALES_MANAGER: {
    label: 'Sales Manager',
    kind: 'USER',
    rank: 0,
    home: '/today',
    hasTeam: true,
    isAgent: false,
  },
  SALES_REP: {
    label: 'Sales Rep',
    kind: 'USER',
    rank: 0,
    home: '/today',
    hasTeam: true,
    isAgent: false,
  },
  MARKETING: {
    label: 'Marketing',
    kind: 'USER',
    rank: 0,
    home: '/segments',
    hasTeam: false,
    isAgent: false,
  },
  SUPPORT_AGENT: {
    label: 'Support Agent',
    kind: 'USER',
    rank: 0,
    home: '/today',
    hasTeam: false,
    isAgent: true,
  },
  VIEWER: {
    label: 'Viewer',
    kind: 'USER',
    rank: 0,
    home: '/today',
    hasTeam: false,
    isAgent: false,
  },
};

/**
 * One row per key. `scopes` lists the eight roles in ROLE_KEYS order:
 * SupA RegA SupportA SalesMgr SalesRep Mktg Agent Viewer.
 */
const ROWS = {
  'contacts:read': { scopes: 'A A A T O A A A', label: 'View contacts' },
  'contacts:write': { scopes: 'A A - T O - A -', label: 'Create and edit contacts' },
  'companies:read': { scopes: 'A A A T O A A A', label: 'View companies' },
  'companies:write': { scopes: 'A A - T O - - -', label: 'Create and edit companies' },
  'deals:read': { scopes: 'A A A T O - - A', label: 'View deals and the pipeline' },
  'deals:write': { scopes: 'A A - T O - - -', label: 'Create, edit and move deals' },
  'deals:reassign': { scopes: 'A A - T - - - -', label: 'Reassign deals to another owner' },
  'forecast:read': { scopes: 'A A A T O - - A', label: 'View the revenue forecast' },
  'activities:read': { scopes: 'A A A T O - A A', label: 'View activities' },
  'activities:write': { scopes: 'A A - T O - A -', label: 'Log activities and complete tasks' },
  'tickets:read': { scopes: 'A A A - - - A A', label: 'View tickets' },
  'tickets:write': { scopes: 'A A - - - - A -', label: 'Open, reply to and close tickets' },
  'tickets:assign': { scopes: 'A A - - - - - -', label: 'Assign tickets' },
  'tickets:configure': { scopes: 'A A - - - - - -', label: 'Configure ticket routing' },
  'segments:read': { scopes: 'A A A - - A - A', label: 'View segments' },
  'segments:write': { scopes: 'A A - - - A - -', label: 'Create and edit segments' },
  'campaigns:read': { scopes: 'A A A - - A - A', label: 'View campaigns' },
  'campaigns:write': { scopes: 'A A - - - A - -', label: 'Create and edit campaigns' },
  'campaigns:send': { scopes: 'A A - - - A - -', label: 'Send campaigns' },
  'outbox:read': { scopes: 'A A A - - A - -', label: 'View the outbox' },
  'analytics:read': { scopes: 'A A A A - A A A', label: 'View trends' },
  'ai:use': { scopes: 'A A - A A A A -', label: 'Use the AI assistant' },
  'users:read': { scopes: 'A A A - - - - -', label: 'View accounts' },
  'users:manage': { scopes: 'A A - - - - - -', label: 'Create and change accounts' },
  'users:manage-admins': { scopes: 'A - - - - - - -', label: 'Act on accounts of equal rank' },
  'users:unlock': { scopes: 'A A A - - - - -', label: 'Unlock accounts' },
  'users:reset-totp': { scopes: 'A A A - - - - -', label: 'Reset two-step verification' },
  'security:manage': { scopes: 'A - - - - - - -', label: 'Change security settings' },
  'audit:read': { scopes: 'A - - - - - - -', label: 'View the audit log' },
} as const satisfies Record<string, { scopes: string; label: string }>;

export type PermissionKey = keyof typeof ROWS;
export const PERMISSION_KEYS = Object.keys(ROWS) as PermissionKey[];

function parseScopes(key: PermissionKey): Partial<Record<RoleKey, ScopeLetter>> {
  const letters = ROWS[key].scopes.split(' ');
  if (letters.length !== ROLE_KEYS.length) throw new Error(`${key}: expected 8 scope letters.`);
  const out: Partial<Record<RoleKey, ScopeLetter>> = {};
  ROLE_KEYS.forEach((role, i) => {
    const letter = letters[i];
    if (letter === 'A' || letter === 'T' || letter === 'O') out[role] = letter;
    else if (letter !== '-') throw new Error(`${key}: "${letter}" is not A, T, O or -.`);
  });
  return out;
}

export interface PermissionDef {
  key: PermissionKey;
  label: string;
  /** Roles that hold the key, with their scope. A role absent here does not hold it. */
  scopes: Partial<Record<RoleKey, ScopeLetter>>;
}

export const PERMISSIONS: readonly PermissionDef[] = PERMISSION_KEYS.map((key) => ({
  key,
  label: ROWS[key].label,
  scopes: parseScopes(key),
}));

/** Scope of `key` for `roleKey`, or null when the role does not hold it. */
export function scopeLetter(roleKey: RoleKey, key: string): ScopeLetter | null {
  return PERMISSIONS.find((p) => p.key === key)?.scopes[roleKey] ?? null;
}

/** Every key the role holds, with its scope. */
export function scopesOf(roleKey: RoleKey): Map<PermissionKey, ScopeLetter> {
  const out = new Map<PermissionKey, ScopeLetter>();
  for (const p of PERMISSIONS) {
    const letter = p.scopes[roleKey];
    if (letter) out.set(p.key, letter);
  }
  return out;
}

/** The JSON written to contract/permissions.json (stable key order). */
export function permissionsContract() {
  return {
    roles: ROLE_KEYS.map((key) => ({ key, ...ROLES[key] })),
    permissions: PERMISSIONS.map((p) => ({ key: p.key, label: p.label, scopes: p.scopes })),
  };
}
