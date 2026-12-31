import type { PermissionKey } from './permissions.js';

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

interface RoleDef {
  label: string;
  kind: RoleKind;
  permissions: readonly PermissionKey[];
}

// The fixed CRM roles (BRIEF.md "Auth and access", DECISIONS row 11). One table: the server
// guards, the client menus (me.permissions, roleCatalog) and the tests all read it.
// - Super Admin: everything, Super Admin accounts included (users:manage-super-admins).
// - Regular Admin: every account except Super Admin accounts; no audit log.
// - Support Admin: reads accounts, unlocks them and resets authenticators, reads sign-in and
//   account events. It changes nothing else. A Super Admin target still needs
//   users:manage-super-admins (rolesPort.canAssist).
// - User kind (Sales Manager, Sales Rep, Marketing, Support Agent, Viewer): no admin key. Their
//   CRM data keys (contacts, deals, tickets, ...) arrive with the modules in slice 0.
export const ROLE_MAP: Record<RoleKey, RoleDef> = {
  SUPER_ADMIN: {
    label: 'Super Admin',
    kind: 'ADMIN',
    permissions: [
      'users:read',
      'users:manage',
      'users:manage-super-admins',
      'users:reset-totp',
      'users:unlock',
      'audit:read',
      'audit:read-security',
    ],
  },
  REGULAR_ADMIN: {
    label: 'Regular Admin',
    kind: 'ADMIN',
    permissions: ['users:read', 'users:manage', 'users:reset-totp', 'users:unlock'],
  },
  SUPPORT_ADMIN: {
    label: 'Support Admin',
    kind: 'ADMIN',
    permissions: ['users:read', 'users:reset-totp', 'users:unlock', 'audit:read-security'],
  },
  SALES_MANAGER: { label: 'Sales Manager', kind: 'USER', permissions: [] },
  SALES_REP: { label: 'Sales Rep', kind: 'USER', permissions: [] },
  MARKETING: { label: 'Marketing', kind: 'USER', permissions: [] },
  SUPPORT_AGENT: { label: 'Support Agent', kind: 'USER', permissions: [] },
  VIEWER: { label: 'Viewer', kind: 'USER', permissions: [] },
};
