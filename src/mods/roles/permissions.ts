/** The permission registry: every key the SDL's @auth may name. Slice 0 adds the CRM data keys. */
export const PERMISSIONS = [
  { key: 'users:read', label: 'View every account, admin accounts included' },
  { key: 'users:manage', label: 'Create and change accounts other than Super Admin accounts' },
  { key: 'users:manage-super-admins', label: 'Create and change Super Admin accounts' },
  { key: 'users:reset-totp', label: 'Reset an authenticator' },
  { key: 'users:unlock', label: 'Unlock an account after failed sign-ins' },
  { key: 'audit:read', label: 'View the audit log' },
  { key: 'audit:read-security', label: 'View sign-in and account events' },
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number]['key'];

export const PERMISSION_KEYS: readonly PermissionKey[] = PERMISSIONS.map((p) => p.key);
