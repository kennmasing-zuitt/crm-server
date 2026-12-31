import { describe, expect, it } from 'vitest';

import { newClient, useTestApp } from '../../../test/harness.js';
import { signedInAs } from '../../../test/session.js';
import { PERMISSION_KEYS, PERMISSIONS, ROLE_KEYS, rolesPort } from '../index.js';

const { app } = useTestApp();
const keysOf = (roleKey: string) => new Set<string>(rolesPort.permissionsFor(roleKey));
const holders = (key: string) => ROLE_KEYS.filter((roleKey) => keysOf(roleKey).has(key));
const ADMINS = ['SUPER_ADMIN', 'REGULAR_ADMIN', 'SUPPORT_ADMIN'] as const;
const USERS = ['SALES_MANAGER', 'SALES_REP', 'MARKETING', 'SUPPORT_AGENT', 'VIEWER'] as const;
const CATALOG = `{ roleCatalog { key label kind permissions } }`;

describe('permission registry and role map', () => {
  it('has unique keys shaped resource:action', () => {
    expect(new Set(PERMISSION_KEYS).size).toBe(PERMISSION_KEYS.length);
    for (const key of PERMISSION_KEYS) expect(key).toMatch(/^[a-z]+:[a-z-]+$/);
    expect(PERMISSIONS.every((p) => p.label.length > 0)).toBe(true);
  });

  it('every key is held by at least one role, and roles hold only registered keys', () => {
    const held = new Set(ROLE_KEYS.flatMap((roleKey) => rolesPort.permissionsFor(roleKey)));
    expect([...held].sort()).toEqual([...PERMISSION_KEYS].sort());
  });

  it('the eight CRM roles, with labels and kinds; an unknown key is an error, not a default', () => {
    expect(
      ROLE_KEYS.map((roleKey) => [roleKey, rolesPort.labelOf(roleKey), rolesPort.kindOf(roleKey)]),
    ).toEqual([
      ['SUPER_ADMIN', 'Super Admin', 'ADMIN'],
      ['REGULAR_ADMIN', 'Regular Admin', 'ADMIN'],
      ['SUPPORT_ADMIN', 'Support Admin', 'ADMIN'],
      ['SALES_MANAGER', 'Sales Manager', 'USER'],
      ['SALES_REP', 'Sales Rep', 'USER'],
      ['MARKETING', 'Marketing', 'USER'],
      ['SUPPORT_AGENT', 'Support Agent', 'USER'],
      ['VIEWER', 'Viewer', 'USER'],
    ]);
    expect(rolesPort.isRoleKey('OWNER')).toBe(false);
    expect(() => rolesPort.permissionsFor('ADMIN')).toThrow(/Unknown role key/);
  });

  it('each admin role holds exactly its keys', () => {
    expect([...keysOf('SUPER_ADMIN')].sort()).toEqual([...PERMISSION_KEYS].sort());
    expect([...keysOf('REGULAR_ADMIN')].sort()).toEqual([
      'users:manage',
      'users:read',
      'users:reset-totp',
      'users:unlock',
    ]);
    expect([...keysOf('SUPPORT_ADMIN')].sort()).toEqual([
      'audit:read-security',
      'users:read',
      'users:reset-totp',
      'users:unlock',
    ]);
  });

  it('no user-kind role holds an admin or audit key', () => {
    for (const roleKey of USERS) expect([...keysOf(roleKey)], roleKey).toEqual([]);
    expect(holders('users:read')).toEqual([...ADMINS]);
    expect(holders('users:manage')).toEqual(['SUPER_ADMIN', 'REGULAR_ADMIN']);
    expect(holders('users:manage-super-admins')).toEqual(['SUPER_ADMIN']);
    expect(holders('audit:read')).toEqual(['SUPER_ADMIN']);
    expect(holders('audit:read-security')).toEqual(['SUPER_ADMIN', 'SUPPORT_ADMIN']);
  });

  it('canManage: only a Super Admin manages a Super Admin; users:manage covers the rest', () => {
    const as = (roleKey: string) => ({ permissions: keysOf(roleKey) });
    for (const target of ROLE_KEYS) {
      expect(rolesPort.canManage(as('SUPER_ADMIN'), target), `SUPER_ADMIN -> ${target}`).toBe(true);
      const regular = target !== 'SUPER_ADMIN';
      expect(rolesPort.canManage(as('REGULAR_ADMIN'), target), `REGULAR_ADMIN -> ${target}`).toBe(
        regular,
      );
      for (const caller of ['SUPPORT_ADMIN', ...USERS]) {
        expect(rolesPort.canManage(as(caller), target), `${caller} -> ${target}`).toBe(false);
      }
    }
  });

  it('canAssist (unlock, reset authenticator): a Super Admin target needs a Super Admin', () => {
    const as = (roleKey: string) => ({ permissions: keysOf(roleKey) });
    for (const caller of ['REGULAR_ADMIN', 'SUPPORT_ADMIN']) {
      expect(rolesPort.canAssist(as(caller), 'SUPER_ADMIN'), caller).toBe(false);
      for (const target of ROLE_KEYS.filter((key) => key !== 'SUPER_ADMIN')) {
        expect(rolesPort.canAssist(as(caller), target), `${caller} -> ${target}`).toBe(true);
      }
    }
    expect(rolesPort.canAssist(as('SUPER_ADMIN'), 'SUPER_ADMIN')).toBe(true);
  });
});

describe('roleCatalog', () => {
  it('admins read the eight roles; user-kind roles and signed-out callers do not', async () => {
    for (const roleKey of ADMINS) {
      const { client } = await signedInAs(app(), roleKey);
      const res = await client.gql<{ roleCatalog: { key: string; permissions: string[] }[] }>(
        CATALOG,
      );
      expect(res.data?.roleCatalog.map((r) => r.key)).toEqual([...ROLE_KEYS]);
      expect(res.data?.roleCatalog[1]).toMatchObject({ label: 'Regular Admin', kind: 'ADMIN' });
    }
    for (const roleKey of USERS) {
      const { client } = await signedInAs(app(), roleKey);
      expect((await client.gql(CATALOG)).code, roleKey).toBe('FORBIDDEN');
    }
    expect((await newClient(app()).gql(CATALOG)).code).toBe('UNAUTHENTICATED');
  });
});
